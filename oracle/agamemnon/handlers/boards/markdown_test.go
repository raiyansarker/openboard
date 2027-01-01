package boards

import (
	"context"
	"encoding/json/v2"
	"fmt"
	"strings"
	"testing"
)

// outline renders a document as a compact shape, so a table case reads as what
// the board would show.
func outline(doc Document) string {
	var nodes []string
	for _, node := range doc.Content {
		nodes = append(nodes, shape(node))
	}
	return strings.Join(nodes, " ")
}

func shape(node Node) string {
	switch node.Type {
	case "text":
		marks := ""
		if len(node.Marks) > 0 {
			names := make([]string, len(node.Marks))
			for i, mark := range node.Marks {
				names[i] = mark.Type
			}
			marks = "{" + strings.Join(names, ",") + "}"
		}
		return fmt.Sprintf("%q%s", node.Text, marks)
	case "hardBreak":
		return "br"
	case "listItem":
		return "li(" + join(node.Content) + ")"
	case "bulletList":
		return "ul(" + join(node.Content) + ")"
	case "orderedList":
		if node.Attrs != nil {
			return fmt.Sprintf("ol(start=%d)(%s)", node.Attrs.Start, join(node.Content))
		}
		return "ol(" + join(node.Content) + ")"
	}
	return "p(" + join(node.Content) + ")"
}

func join(nodes []Node) string {
	parts := make([]string, len(nodes))
	for i, node := range nodes {
		parts[i] = shape(node)
	}
	return strings.Join(parts, " ")
}

// parse builds a document and then reads it back through the same validator the
// HTTP and MCP paths use, so the markdown can never widen what is storable.
func parse(t *testing.T, src string) Document {
	t.Helper()
	doc := markdownDocument(src)
	if err := validate(doc); err != nil {
		t.Fatalf("readDocument rejected the parser output for %q: %v", src, err)
	}
	return doc
}

func validate(doc Document) error {
	encoded, err := json.Marshal(doc)
	if err != nil {
		return err
	}
	var input object
	if err = json.Unmarshal(encoded, &input); err != nil {
		return err
	}
	_, _, err = readDocument(context.Background(), "org", input)
	return err
}

func TestMarkdownDocument(t *testing.T) {
	for _, testCase := range []struct{ name, source, want string }{
		{"prose", "Review ready", `p("Review ready")`},
		{"two lines", "First\nSecond", `p("First") p("Second")`},
		{"blank line", "First\n\nSecond", `p("First") p() p("Second")`},
		{"bold asterisks", "Ship **today**", `p("Ship " "today"{bold})`},
		{"bold underscores", "Ship __today__", `p("Ship " "today"{bold})`},
		{"italic", "Ship *today*", `p("Ship " "today"{italic})`},
		{"italic underscore", "Ship _today_", `p("Ship " "today"{italic})`},
		{"strike", "Ship ~~today~~", `p("Ship " "today"{strike})`},
		{"code", "Run `go test`", `p("Run " "go test"{code})`},
		{"code keeps delimiters literal", "Run `**x**`", `p("Run " "**x**"{code})`},
		{"nested marks", "**bold *both* end**", `p("bold "{bold} "both"{bold,italic} " end"{bold})`},
		{"start of line bold", "**Ship it**", `p("Ship it"{bold})`},
		{"end of sentence", "Ship **now**.", `p("Ship " "now"{bold} ".")`},
		{"bullets", "- one\n- two", `ul(li(p("one")) li(p("two")))`},
		{"bullet markers agree", "+ one\n* two\n- three", `ul(li(p("one")) li(p("two")) li(p("three")))`},
		{"numbered list omits start", "1. one\n2. two", `ol(li(p("one")) li(p("two")))`},
		{"numbered list keeps start", "3. three\n4. four", `ol(start=3)(li(p("three")) li(p("four")))`},
		{"list between prose", "Intro\n- one\nOuttro", `p("Intro") ul(li(p("one"))) p("Outtro")`},
		{"list item formatting", "- **one**", `ul(li(p("one"{bold})))`},
		{"emphasis inside code stays literal", "`a **b**`", `p("a **b**"{code})`},
		{"three marks nested", "**a *b ~~c~~ d* e**", `p("a "{bold} "b "{bold,italic} "c"{bold,italic,strike} " d"{bold,italic} " e"{bold})`},
		{"crlf lines", "**a**\r\n**b**", `p("a"{bold}) p("b"{bold})`},
		{"nested indentation flattens", "- a\n  - b", `ul(li(p("a")) li(p("b")))`},
		{"delimiters glued to a word stay literal", "**a**b**c**", `p("**a**b**c**")`},
		{"heading stays literal", "# Heading", `p("# Heading")`},
		{"quote stays literal", "> quote", `p("> quote")`},
		{"fenced code stays literal", "```\nx\n```", "p(\"```\") p(\"x\") p(\"```\")"},
		{"fence protects list and emphasis", "```md\n- **x**\n```\n**y**", "p(\"```md\") p(\"- **x**\") p(\"```\") p(\"y\"{bold})"},
		{"shorter fence inside example", "~~~~\n~~~\n1. x\n~~~~", `p("~~~~") p("~~~") p("1. x") p("~~~~")`},
		{"link stays literal", "[x](https://example.test)", `p("[x](https://example.test)")`},
		{"link syntax renders as text", "See [docs](https://example.test)", `p("See [docs](https://example.test)")`},
		{"mention stays literal", "Ping @Hera", `p("Ping @Hera")`},
		{"unclosed bold stays literal", "Ship **today", `p("Ship **today")`},
		{"padded bold stays literal", "Ship ** today **", `p("Ship ** today **")`},
		{"unclosed backtick stays literal", "Run `go test", "p(\"Run `go test\")"},
		{"operator stays literal", "2 * 3 * 4", `p("2 * 3 * 4")`},
		{"snake case stays literal", "snake_case_name", `p("snake_case_name")`},
		{"lone asterisk stays literal", "a * b", `p("a * b")`},
		{"empty source has one paragraph", "", `p()`},
		{"list markers without space stay literal", "-one", `p("-one")`},
		{"number without space stays literal", "1.one", `p("1.one")`},
		{"zero start falls back to text", "0. one", `p("0. one")`},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			if got := outline(parse(t, testCase.source)); got != testCase.want {
				t.Errorf("markdownDocument(%q)\n got: %s\nwant: %s", testCase.source, got, testCase.want)
			}
		})
	}
}

// A line may carry any number of separate runs. Counting the tail of the line
// as nesting used to stop parsing after the sixth, leaving the rest literal.
func TestMarkdownKeepsParsingEveryRunOnALine(t *testing.T) {
	runs := []string{"a", "b", "c", "d", "e", "f", "g", "h", "i"}
	source := "**" + strings.Join(runs, "** **") + "**"
	doc := parse(t, source)
	bold := 0
	walk(doc.Content, func(node *Node) {
		for _, mark := range node.Marks {
			if mark.Type == "bold" {
				bold++
			}
		}
	})
	if bold != len(runs) {
		t.Errorf("%d runs produced %d bold segments, want %d: %s", len(runs), bold, len(runs), outline(doc))
	}
}

// Delimiter soup at the tool's size limit must not panic, hang or lose text.
func TestMarkdownSurvivesPathologicalDelimiters(t *testing.T) {
	for _, source := range []string{
		strings.Repeat("**", 2000),
		strings.Repeat("*a", 2000),
		strings.Repeat("`", 2000),
		strings.Repeat("~~", 2000),
	} {
		doc := markdownDocument(source)
		if text := nodeText(doc.Content, "\n"); text != source {
			t.Errorf("%d delimiters lost text: %d characters survived", len(source), len(text))
		}
		if err := validate(doc); err != nil {
			t.Errorf("%d delimiters produced an unstorable document: %v", len(source), err)
		}
	}
}

// A tool must never create the nodes that attribute or attach: the parser has no
// way to emit them, and the validator still refuses them from anywhere else.
func TestMarkdownNeverProducesMentionsOrAttachments(t *testing.T) {
	doc := parse(t, "@Hera **@Hera** ![x](https://example.test/a.png) @Hera")
	walk(doc.Content, func(node *Node) {
		if node.Type == "mention" || node.Type == "image" {
			t.Errorf("markdown produced a %s node", node.Type)
		}
	})
	if mentions := doc.mentions(); len(mentions) != 0 {
		t.Errorf("markdown produced mentions: %v", mentions)
	}
}

func TestPlainDocumentMatchesUnformattedText(t *testing.T) {
	doc := plainDocument(strings.Split("Review ready\n\nSecond", "\n"))
	if got, want := outline(doc), `p("Review ready") p() p("Second")`; got != want {
		t.Errorf("plainDocument\n got: %s\nwant: %s", got, want)
	}
	// Markdown syntax is text, not formatting, on this path.
	doc = plainDocument([]string{"**bold**"})
	if got, want := outline(doc), `p("**bold**")`; got != want {
		t.Errorf("plainDocument\n got: %s\nwant: %s", got, want)
	}
}

// The tool advertises 4000 characters. Dense formatting costs more bytes in the
// stored document, so the 48000-byte ceiling documents.go enforces bounds it,
// exactly as it does for the web editor.
func TestMarkdownStaysWithinDocumentLimits(t *testing.T) {
	dense := strings.Repeat("- **a** `b` ~~c~~ *d*\n", 50)
	if len(dense) > 4000 {
		t.Fatalf("case is %d characters, over the 4000 the tool allows", len(dense))
	}
	parse(t, dense)

	plain := strings.Repeat("word ", 800)
	if len(plain) != 4000 {
		t.Fatalf("case is %d characters, want 4000", len(plain))
	}
	parse(t, plain)

	over := strings.Repeat("- **a** `b` ~~c~~ *d*\n", 144)
	if err := validate(markdownDocument(over)); err == nil {
		t.Error("a document past the stored-size ceiling was accepted")
	}
}
