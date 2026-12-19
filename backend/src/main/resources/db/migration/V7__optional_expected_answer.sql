-- Allow manual and direct-PDF-imported questions without mandatory reference answers
ALTER TABLE question_bank_items ALTER COLUMN expected_answer DROP NOT NULL;
