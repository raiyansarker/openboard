-- A local sample for exploring OpenBoard. Never run as part of a deployment.
INSERT OR IGNORE INTO boards (id, title, created_at, updated_at, organization_id)
VALUES ('24a74107-eb8d-48ad-b387-ddd0acd76c0a', 'Studio launch', unixepoch() * 1000, unixepoch() * 1000, (SELECT id FROM organization WHERE (SELECT count(*) FROM organization)=1));

WITH starter(id, title, color, position) AS (VALUES
  ('01101100-0000-4000-8000-000000000001', 'Backlog',     'gray',   'a0'),
  ('01101100-0000-4000-8000-000000000002', 'In progress', 'orange', 'a1'),
  ('01101100-0000-4000-8000-000000000003', 'In review',   'violet', 'a2'),
  ('01101100-0000-4000-8000-000000000004', 'Done',        'green',  'a3')
)
INSERT OR IGNORE INTO lists (id, board_id, title, color, position)
SELECT starter.id, boards.id, starter.title, starter.color, starter.position
FROM starter, boards WHERE boards.id='24a74107-eb8d-48ad-b387-ddd0acd76c0a' AND boards.revision=0;

WITH starter(num, list_num, pos, title, description, labels, cover, due, done, checklist) AS (VALUES
  (1, 1, 'a0', 'Explore art direction', 'Gather references for the studio website and choose a direction for the first round of concepts.', '[{"name":"Design","color":"violet"}]', 'fold', date('now', '+5 days'), 0,
    '[{"id":"20000000-0000-4000-8000-000000000001","text":"Collect visual references","done":true},{"id":"20000000-0000-4000-8000-000000000002","text":"Build a moodboard","done":false},{"id":"20000000-0000-4000-8000-000000000003","text":"Review with the team","done":false}]'),
  (2, 1, 'a1', 'Write the launch newsletter', 'Introduce the studio, our first projects and how to get in touch.', '[{"name":"Content","color":"blue"}]', NULL, date('now', '+9 days'), 0, '[]'),
  (3, 1, 'a2', 'Research hosting options', '', '[{"name":"Development","color":"green"}]', NULL, NULL, 0,
    '[{"id":"20000000-0000-4000-8000-000000000004","text":"Compare pricing","done":false},{"id":"20000000-0000-4000-8000-000000000005","text":"Check regional availability","done":false}]'),
  (4, 2, 'a0', 'Build the landing page', 'Translate the approved wireframes into a responsive layout.', '[{"name":"Development","color":"green"},{"name":"Priority","color":"rose"}]', NULL, date('now', '+2 days'), 0,
    '[{"id":"20000000-0000-4000-8000-000000000006","text":"Navigation","done":true},{"id":"20000000-0000-4000-8000-000000000007","text":"Hero section","done":true},{"id":"20000000-0000-4000-8000-000000000008","text":"Project gallery","done":true},{"id":"20000000-0000-4000-8000-000000000009","text":"Contact form","done":false},{"id":"20000000-0000-4000-8000-000000000010","text":"Mobile testing","done":false}]'),
  (5, 2, 'a1', 'Refine the visual identity', 'Test the symbol at small sizes and finish the color palette.', '[{"name":"Branding","color":"orange"}]', 'bloom', date('now', '+4 days'), 0, '[]'),
  (6, 2, 'a2', 'Draft the studio story', 'A short introduction for the About page.', '[{"name":"Content","color":"blue"}]', NULL, NULL, 0, '[]'),
  (7, 3, 'a0', 'Review social templates', 'Check cropping across square, vertical and landscape formats.', '[{"name":"Design","color":"violet"}]', 'tide', date('now', '+1 day'), 0, '[]'),
  (8, 3, 'a1', 'Proofread project case studies', '', '[{"name":"Content","color":"blue"}]', NULL, date('now', '+3 days'), 0,
    '[{"id":"20000000-0000-4000-8000-000000000011","text":"Atlas","done":true},{"id":"20000000-0000-4000-8000-000000000012","text":"Common Ground","done":true},{"id":"20000000-0000-4000-8000-000000000013","text":"Sonder","done":false}]'),
  (9, 4, 'a0', 'Define the launch plan', 'Agree on the launch date, scope and success criteria.', '[{"name":"Strategy","color":"rose"}]', NULL, date('now', '-3 days'), 1,
    '[{"id":"20000000-0000-4000-8000-000000000014","text":"Pick a date","done":true},{"id":"20000000-0000-4000-8000-000000000015","text":"Set milestones","done":true}]'),
  (10, 4, 'a1', 'Register the domain', '', '[{"name":"Development","color":"green"}]', NULL, date('now', '-2 days'), 1, '[]'),
  (11, 4, 'a2', 'Choose a type system', 'Choose a display face and test body copy at reading sizes.', '[{"name":"Branding","color":"orange"}]', 'orbit', NULL, 1, '[]')
)
INSERT OR IGNORE INTO cards
  (id, board_id, list_id, position, title, description, labels, cover, due_date, completed, checklist)
SELECT printf('10000000-0000-4000-8000-%012d', num), boards.id,
  printf('01101100-0000-4000-8000-%012d', list_num), pos, starter.title,
  description, labels, starter.cover, due, done, checklist
FROM starter, boards WHERE boards.id='24a74107-eb8d-48ad-b387-ddd0acd76c0a' AND boards.revision=0;

-- Seed a discussion once on an untouched demo board. Subsequent runs preserve edits.
WITH thread(id, author, age, revision, body) AS (VALUES
  ('30000000-0000-4000-8000-000000000001', 'Noor', 12300, 1,
    '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Could we try one direction with "},{"type":"text","marks":[{"type":"bold"}],"text":"warmer colors"},{"type":"text","text":"? The orange paper study feels promising."}]}]}'),
  ('30000000-0000-4000-8000-000000000002', 'Alex', 3600, 2,
    '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Yes, I’ll bring two variations to the review."}]}]}')
)
INSERT OR IGNORE INTO comments (id, card_id, author, created_at, revision, body)
SELECT thread.id, '10000000-0000-4000-8000-000000000001', author,
       (unixepoch() - age) * 1000, thread.revision, body
FROM thread, boards WHERE boards.id='24a74107-eb8d-48ad-b387-ddd0acd76c0a' AND boards.revision=0;

UPDATE cards SET comment_count=2, comments_revision=2,
  description_doc='{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Gather references for the "},{"type":"text","text":"studio website","marks":[{"type":"bold"}]},{"type":"text","text":" and choose a direction for the first round of concepts."}]}]}'
WHERE id='10000000-0000-4000-8000-000000000001' AND board_id IN
  (SELECT id FROM boards WHERE id='24a74107-eb8d-48ad-b387-ddd0acd76c0a' AND revision=0);
UPDATE boards SET revision=2 WHERE id='24a74107-eb8d-48ad-b387-ddd0acd76c0a' AND revision=0;
