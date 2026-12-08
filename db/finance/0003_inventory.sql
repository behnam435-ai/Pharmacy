-- فهرست موجودی/فروش ژنریک (آپلود از اکسل). داده به‌صورت چند تکهٔ JSON فشرده ذخیره می‌شود.
CREATE TABLE IF NOT EXISTS inventory_chunks (
  upload_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (upload_id, idx)
);
CREATE TABLE IF NOT EXISTS inventory_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  upload_id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  stock_rows INTEGER NOT NULL,
  sales_rows INTEGER NOT NULL,
  groups INTEGER NOT NULL,
  chunks INTEGER NOT NULL
);
