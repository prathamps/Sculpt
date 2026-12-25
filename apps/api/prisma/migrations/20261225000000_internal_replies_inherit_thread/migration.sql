UPDATE "Comment" AS reply
SET "internal" = true
FROM "Comment" AS root
WHERE reply."parent_id" = root."id"
  AND root."internal" = true
  AND reply."internal" = false;
