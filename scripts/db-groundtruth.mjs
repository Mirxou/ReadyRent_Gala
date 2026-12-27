// scripts/db-groundtruth.mjs — تحقق أرضي من ادعاءات VICTORY-V4 (قراءة فقط)
// B3 (Phase B): أزيل استعلام جدول `services` المكسور (لا وجود له في المخطط —
// الخدمات المحلية على `local_guide_services`) وحُاذي عدّاد الجرد مع المخطط
// الفعلي ذي الـ42 نموذجاً (أضيفت payments/contracts/notifications/
// activity_logs/email_logs/payout_requests).
// المسار يقبل تجاوزاً صريحاً: bun scripts/db-groundtruth.mjs [dbPath]
// (مرآة CI: bun scripts/db-groundtruth.mjs /tmp/verify_phase_b.db)
import { Database } from "bun:sqlite";
const DB_PATH = process.argv[2] ?? "db/custom.db";
const db = new Database(DB_PATH, { readonly: true });
const q = (label, sql) => console.log(label, JSON.stringify(db.prepare(sql).all()));

q("users:", "SELECT email, wallet_balance, role FROM users WHERE email LIKE '%standard.dz'");
q("booking e1359:", "SELECT id, status, escrow_status, total_price FROM bookings WHERE id LIKE '%e1359%'");
q("tx-tail(4):", "SELECT type, amount, note FROM transactions WHERE user_id=(SELECT id FROM users WHERE email='user@standard.dz') ORDER BY created_at DESC LIMIT 4");
q("revenue-total:", "SELECT source, SUM(amount) AS total, COUNT(*) AS rows FROM platform_revenue GROUP BY source");
q("counts:", "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM bookings) AS bookings, (SELECT COUNT(*) FROM transactions) AS tx, (SELECT COUNT(*) FROM ledger_entries) AS ledger, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM contracts) AS contracts, (SELECT COUNT(*) FROM notifications) AS notifications, (SELECT COUNT(*) FROM activity_logs) AS activity_logs, (SELECT COUNT(*) FROM email_logs) AS email_logs, (SELECT COUNT(*) FROM payout_requests) AS payout_requests");
q("escrow:", "SELECT escrow_status, COUNT(*) AS n FROM bookings GROUP BY escrow_status");
q("guide-services:", "SELECT COUNT(*) AS svc FROM local_guide_services");
