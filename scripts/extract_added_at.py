# -*- coding: utf-8 -*-
"""从微信 contact.db 的 extra_buffer 提取加好友时间（protobuf 字段 41），输出 JSON。"""
import json
import sqlite3
import sys
from datetime import datetime, timezone

sys.stdout.reconfigure(encoding="utf-8")

DB = r"D:\wechat-export\out\contact_decrypted.db"
OUT = r"D:\tmp\added_at.json"


def parse_fields(b):
    fields, i = {}, 0
    try:
        while i < len(b):
            tag, sh = 0, 0
            while True:
                x = b[i]; i += 1; tag |= (x & 0x7f) << sh; sh += 7
                if not x & 0x80:
                    break
            fno, wt = tag >> 3, tag & 7
            if wt == 0:
                v, sh = 0, 0
                while True:
                    x = b[i]; i += 1; v |= (x & 0x7f) << sh; sh += 7
                    if not x & 0x80:
                        break
                fields.setdefault(fno, []).append(('v', v))
            elif wt == 2:
                ln, sh = 0, 0
                while True:
                    x = b[i]; i += 1; ln |= (x & 0x7f) << sh; sh += 7
                    if not x & 0x80:
                        break
                fields.setdefault(fno, []).append(('s', bytes(b[i:i + ln]))); i += ln
            elif wt == 5:
                i += 4
            elif wt == 1:
                i += 8
            else:
                break
    except IndexError:
        pass
    return fields


con = sqlite3.connect(DB)
rows = con.execute(
    "SELECT username, remark, nick_name, extra_buffer FROM contact "
    "WHERE username NOT LIKE '%@%' AND username NOT LIKE 'gh\\_%' ESCAPE '\\'"
).fetchall()

out = []
for username, remark, nick, eb in rows:
    if not username:
        continue
    f41 = parse_fields(eb or b'').get(41, [('v', 0)])[0][1]
    if not f41:
        continue
    dt = datetime.fromtimestamp(f41, tz=timezone.utc)
    out.append({
        "wxid": username,
        "remark": remark or "",
        "nickname": nick or "",
        "added_at": dt.isoformat().replace("+00:00", "Z"),
    })

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)

print(f"导出 {len(out)} 条加好友时间 -> {OUT}")
for r in out[:5]:
    print(" ", r["remark"] or r["nickname"], r["added_at"])
