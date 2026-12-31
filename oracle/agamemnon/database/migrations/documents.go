package migrations

import "context"

func cardDocuments(ctx context.Context) error {
	return statements(ctx,
		`ALTER TABLE cards ADD COLUMN description_doc TEXT
            CHECK(description_doc IS NULL OR (json_valid(description_doc) AND json_type(description_doc)='object'))`,
	)
}
