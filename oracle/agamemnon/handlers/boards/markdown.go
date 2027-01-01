package boards

import (
	"strconv"
	"strings"
)

// Tool text arrives as markdown because that is what a model writes, but the
// board stores only the nodes and marks the web editor can author. The dialect
// below is the editor's own set of typing shortcuts, nothing more: bold,
// italic, strike, inline code, bullet and ordered lists. Every other construct
// — headings, quotes, fenced code, links, images — stays literal text, and a
// tool can never produce a mention or an attachment. Validation in
// documents.go re-reads whatever this file builds, so a mistake here still
// cannot widen what is stored.
const (
	plainFormat    = "plain"
	markdownFormat = "markdown"
)

// Openers are tried longest first, so ** opens bold rather than two italics.
// Every delimiter matches the editor's shortcut: an opener starts a line or
// follows a space, and its content is not padded with spaces.
var markdownMarks = []struct {
	open, close, mark string
}{
	{"**", "**", "bold"},
	{"__", "__", "bold"},
	{"~~", "~~", "strike"},
	{"`", "`", "code"},
	{"*", "*", "italic"},
	{"_", "_", "italic"},
}

// markdownDocument builds a document from the supported markdown. Each line is
// its own paragraph, as plain text is today, so a comment reads the same
// whether or not it uses formatting.
func markdownDocument(src string) Document {
	doc := Document{Type: "doc", Content: make([]Node, 0, 4)}
	var items []Node
	listType := ""
	start := 0
	flush := func() {
		if listType == "" {
			return
		}
		item := Node{Type: listType, Content: items}
		// A list that starts at 1 omits attrs, so the stored document matches
		// one the browser writes.
		if listType == "orderedList" && start != 1 {
			item.Attrs = &Attributes{Start: start}
		}
		doc.Content = append(doc.Content, item)
		items, listType, start = nil, "", 0
	}
	var fence string
	for _, line := range strings.Split(src, "\n") {
		// Keep examples verbatim, including the fence lines themselves.
		trimmed := strings.TrimSpace(line)
		if fence != "" {
			doc.Content = append(doc.Content, textParagraph(strings.TrimSuffix(line, "\r")))
			if strings.HasPrefix(trimmed, fence) && strings.Trim(trimmed, fence[:1]) == "" {
				fence = ""
			}
			continue
		}
		if strings.HasPrefix(trimmed, "```") || strings.HasPrefix(trimmed, "~~~") {
			rest := strings.TrimLeft(trimmed, trimmed[:1])
			if !strings.Contains(rest, trimmed[:1]) {
				flush()
				fence = trimmed[:len(trimmed)-len(rest)]
				doc.Content = append(doc.Content, textParagraph(strings.TrimSuffix(line, "\r")))
				continue
			}
		}
		if text, ok := bulletItem(line); ok {
			if listType != "bulletList" {
				flush()
				listType = "bulletList"
			}
			items = append(items, listItem(text))
			continue
		}
		if number, text, ok := orderedItem(line); ok {
			if listType != "orderedList" {
				flush()
				listType = "orderedList"
				start = number
			}
			items = append(items, listItem(text))
			continue
		}
		flush()
		doc.Content = append(doc.Content, markdownParagraph(line))
	}
	flush()
	if len(doc.Content) == 0 {
		doc.Content = append(doc.Content, Node{Type: "paragraph"})
	}
	return doc
}

// plainDocument keeps the unformatted path byte for byte as it was.
func plainDocument(lines []string) Document {
	doc := Document{Type: "doc", Content: make([]Node, 0, len(lines))}
	for _, line := range lines {
		doc.Content = append(doc.Content, textParagraph(line))
	}
	return doc
}

// textParagraph stores a line exactly as given, which is what a caller that
// sent no format expects: its asterisks stay asterisks.
func textParagraph(text string) Node {
	p := Node{Type: "paragraph"}
	if text != "" {
		p.Content = []Node{{Type: "text", Text: text}}
	}
	return p
}

// markdownParagraph stores a line with the supported formatting applied.
func markdownParagraph(text string) Node {
	text = strings.TrimRight(text, "\r")
	p := Node{Type: "paragraph"}
	if strings.TrimSpace(text) != "" {
		p.Content = inline(text, nil, 0)
	}
	return p
}

func listItem(text string) Node {
	return Node{Type: "listItem", Content: []Node{markdownParagraph(text)}}
}

func bulletItem(line string) (string, bool) {
	text := strings.TrimLeft(strings.TrimRight(line, "\r"), " \t")
	if len(text) < 2 || text[1] != ' ' {
		return "", false
	}
	switch text[0] {
	case '-', '+', '*':
		return strings.TrimSpace(text[2:]), true
	}
	return "", false
}

func orderedItem(line string) (int, string, bool) {
	text := strings.TrimLeft(strings.TrimRight(line, "\r"), " \t")
	digits := 0
	for digits < len(text) && digits < 9 && text[digits] >= '0' && text[digits] <= '9' {
		digits++
	}
	if digits == 0 || digits+1 >= len(text) || text[digits] != '.' || text[digits+1] != ' ' {
		return 0, "", false
	}
	number, err := strconv.Atoi(text[:digits])
	// Outside this range a stored list would be rejected on the way in.
	if err != nil || number < 1 || number > 999999999 {
		return 0, "", false
	}
	return number, strings.TrimSpace(text[digits+2:]), true
}

// span locates one emphasised or code region: an opener at start, content in
// [from, to), and a closer ending at end.
type span struct {
	start, from, to, end int
	mark                 string
}

const markdownNesting = 6

func inline(src string, marks []Mark, depth int) []Node {
	// Accumulate siblings in one slice. Only nested marks need recursion.
	var nodes []Node
	for src != "" {
		found, ok := findSpan(src)
		if !ok || depth >= markdownNesting {
			return append(nodes, Node{Type: "text", Text: src, Marks: marks})
		}
		if found.start > 0 {
			nodes = append(nodes, Node{Type: "text", Text: src[:found.start], Marks: marks})
		}
		content := src[found.from:found.to]
		if found.mark == "code" {
			// Code reads verbatim: its content is never parsed for other marks.
			nodes = append(nodes, Node{Type: "text", Text: content, Marks: withMark(marks, "code")})
		} else {
			nodes = append(nodes, inline(content, withMark(marks, found.mark), depth+1)...)
		}
		src = src[found.end:]
	}
	return nodes
}

// findSpan reports the earliest delimiter pair that closes on the same line
// with non-empty, unpadded content. Anything else is left as literal text,
// which is why a lone asterisk in prose survives.
func findSpan(src string) (span, bool) {
	for i := 0; i < len(src); i++ {
		if i > 0 && !isSpace(src[i-1]) {
			continue
		}
		for _, delimiter := range markdownMarks {
			if !strings.HasPrefix(src[i:], delimiter.open) {
				continue
			}
			from := i + len(delimiter.open)
			if from >= len(src) || isSpace(src[from]) {
				continue
			}
			gap := strings.Index(src[from:], delimiter.close)
			if gap <= 0 {
				continue
			}
			to := from + gap
			if isSpace(src[to-1]) {
				continue
			}
			end := to + len(delimiter.close)
			// A closer inside a word would end a mark the author never closed.
			if end < len(src) && !endsSpan(src[end]) {
				continue
			}
			return span{start: i, from: from, to: to, end: end, mark: delimiter.mark}, true
		}
	}
	return span{}, false
}

func withMark(marks []Mark, name string) []Mark {
	for _, mark := range marks {
		if mark.Type == name {
			return marks
		}
	}
	added := make([]Mark, len(marks), len(marks)+1)
	copy(added, marks)
	return append(added, Mark{Type: name})
}

func isSpace(c byte) bool { return c == ' ' || c == '\t' }

func endsSpan(c byte) bool {
	switch c {
	case ' ', '\t', '.', ',', '!', '?', ';', ':', ')', ']', '}', '"', '\'':
		return true
	}
	return false
}
