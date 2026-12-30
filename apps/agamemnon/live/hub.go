// Package live wakes connected board readers after commits. The canonical
// revisions and membership decisions always come from the database.
package live

import "sync"

type Hub struct {
	mu    sync.Mutex
	rooms map[string]map[chan struct{}]struct{}
}

func New() *Hub {
	return &Hub{rooms: make(map[string]map[chan struct{}]struct{})}
}

func (h *Hub) Subscribe(id string) (<-chan struct{}, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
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

// Role and session changes can affect sockets on several boards. Queue
// a single reauthorization per connection, even when updates overlap.
func (h *Hub) Reauthorize() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, room := range h.rooms {
		signal(room)
	}
}
