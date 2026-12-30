// Package live wakes local board readers. All access checks and event data
// still come from the application's PostgreSQL queries.
package live

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

type Hub struct {
	mu        sync.Mutex
	rooms     map[string]map[chan struct{}]struct{}
	listenURL string
	stop      context.CancelFunc
}

func New(listenURL string) *Hub {
	return &Hub{rooms: make(map[string]map[chan struct{}]struct{}), listenURL: listenURL}
}

func (h *Hub) Subscribe(id string) (<-chan struct{}, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.rooms) == 0 && h.listenURL != "" {
		ctx, stop := context.WithCancel(context.Background())
		h.stop = stop
		go h.listen(ctx)
	}
	room := h.rooms[id]
	if room == nil {
		room = make(map[chan struct{}]struct{})
		h.rooms[id] = room
	}
	wake := make(chan struct{}, 1)
	room[wake] = struct{}{}
	wake <- struct{}{}
	return wake, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(room, wake)
		if len(room) == 0 {
			delete(h.rooms, id)
		}
		if len(h.rooms) == 0 && h.stop != nil {
			h.stop()
			h.stop = nil
		}
	}
}

func (h *Hub) Notify(id string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	signal(h.rooms[id])
}

// One pending wake is enough. A slow client reconciles all missed revisions
// without growing a per-socket backlog or stalling other subscribers.
func signal(room map[chan struct{}]struct{}) {
	for wake := range room {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
}

// One optional dedicated connection per API process, only while clients are
// connected. Local writes still wake readers if the listener goes offline.
func (h *Hub) listen(ctx context.Context) {
	for ctx.Err() == nil {
		h.receive(ctx)
		if ctx.Err() != nil {
			return
		}
		// pgx connection errors can contain credentials. Never log the DSN.
		slog.Warn("Live listener disconnected. Retrying in 5 seconds.")
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func (h *Hub) receive(ctx context.Context) {
	setup, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	conn, err := pgx.Connect(setup, h.listenURL)
	if err != nil {
		return
	}
	defer func() {
		stop, done := context.WithTimeout(context.Background(), time.Second)
		defer done()
		conn.Close(stop)
	}()
	if _, err := conn.Exec(setup, "LISTEN openboard_live"); err != nil {
		return
	}
	// A commit may have landed just before LISTEN became active.
	h.mu.Lock()
	for _, room := range h.rooms {
		signal(room)
	}
	h.mu.Unlock()

	for {
		message, err := conn.WaitForNotification(ctx)
		if err != nil {
			return
		}
		h.Notify(message.Payload)
	}
}
