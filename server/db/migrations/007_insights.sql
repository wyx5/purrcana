-- v7：画像洞察 + 追问摘要缓存
--
-- 1) readings 冗余存一份 keywords / tags。
--    这两项本来只躺在 interpretations.payload 里，每次算「你最近在问什么」
--    都要解开整份解读（几百到两千字）。拆成独立两列后，聚合只读这两列。
--
-- 2) followup_digests 缓存追问的折叠摘要。
--    服务重启后重放对话需要把较早的轮次压成一段要点；压一次就存下来，
--    不必每次启动重新算。upto_id 记录摘要覆盖到哪一条，新对话进来只补增量。

ALTER TABLE readings ADD COLUMN keywords TEXT;
ALTER TABLE readings ADD COLUMN tags TEXT;

-- 回填：每个 reading 取版本号最大的那版解读
UPDATE readings
   SET keywords = (
         SELECT json_extract(i.payload, '$.keywords')
           FROM interpretations i
          WHERE i.reading_id = readings.id
          ORDER BY i.version DESC LIMIT 1),
       tags = (
         SELECT json_extract(i.payload, '$.memory.tags')
           FROM interpretations i
          WHERE i.reading_id = readings.id
          ORDER BY i.version DESC LIMIT 1)
 WHERE EXISTS (SELECT 1 FROM interpretations i WHERE i.reading_id = readings.id);

CREATE TABLE IF NOT EXISTS followup_digests (
  reading_id TEXT NOT NULL,
  version    INTEGER NOT NULL,
  upto_id    TEXT NOT NULL,
  covered    INTEGER NOT NULL,
  digest     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (reading_id, version),
  FOREIGN KEY (reading_id) REFERENCES readings(id) ON DELETE CASCADE
);
