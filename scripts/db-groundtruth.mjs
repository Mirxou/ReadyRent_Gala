// scripts/db-groundtruth.mjs — تحقق أرضي من ادعاءات VICTORY-V4 (قراءة فقط)
import { Database } from "bun:sqlite";
const db = new Database("db/custom.db", { readonly: true });
const q = (label, sql) => console.log(label, JSON.stringify(db.prepare(sql).all()));

q("users:", "SELECT email, wallet_balance, role FROM users WHERE email LIKE '%standard.dz'");
q("booking e1359:", "SELECT id, status, escrow_status, total_price FROM bookings WHERE id LIKE '%e1359%'");
q("tx-tail(4):", "SELECT type, amount, note FROM transactions WHERE user_id=(SELECT id FROM users WHERE email='user@standard.dz') ORDER BY created_at DESC LIMIT 4");
q("revenue-total:", "SELECT source, SUM(amount) AS total, COUNT(*) AS rows FROM platform_revenue GROUP BY source");
q("counts:", "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM bookings) AS bookings, (SELECT COUNT(*) FROM transactions) AS tx, (SELECT COUNT(*) FROM ledger_entries) AS ledger");
q("escrow:", "SELECT escrow_status, COUNT(*) AS n FROM bookings GROUP BY escrow_status");
q("service-cats:", "SELECT COUNT(*) AS svc FROM services");
