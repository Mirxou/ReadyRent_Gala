# STANDARD.Rent — Backup & Disaster Recovery Plan

## RPO/RTO Targets

| Metric | Target | Description |
|--------|--------|-------------|
| **RPO** (Recovery Point Objective) | ≤ 1 hour | Maximum acceptable data loss |
| **RTO** (Recovery Time Objective) | ≤ 4 hours | Maximum acceptable downtime |

## Backup Strategy

### Database (PostgreSQL)
- **Frequency:** Continuous WAL archiving + daily full backups
- **Retention:** 30 days of daily backups, 7 days of hourly
- **Tool:** `pg_basebackup` + WAL archiving to S3-compatible storage
- **Verification:** Weekly restore test on staging environment

### Redis (Rate Limiter + Idempotency)
- **Frequency:** AOF persistence every second
- **Retention:** 7 days
- **Recovery:** Restart from RDB snapshot if AOF corrupted

### Cloudinary (Images)
- **Built-in redundancy:** Cloudinary handles CDN replication
- **Backup:** Periodic export of asset manifest to S3

### Application Code
- **Source:** Git repository (GitHub)
- **Deployment:** Docker images in container registry
- **Rollback:** Revert to previous Docker image tag

## Recovery Procedures

### Scenario 1: Database Corruption
1. Stop application servers
2. Restore from latest backup to new PostgreSQL instance
3. Replay WAL logs to point of failure (max 1 hour loss)
4. Update DATABASE_URL to new instance
5. Restart application servers
6. Verify data integrity (checksums, row counts)

### Scenario 2: Redis Failure
1. Rate limiter falls back to in-memory (automatic)
2. Idempotency keys lost — duplicates possible but rare
3. Restart Redis from RDB snapshot
4. Rebuild AOF from snapshot
5. Monitor for duplicate operations (manual reconciliation)

### Scenario 3: Complete Region Failure
1. Activate DR site (different region)
2. Restore database from off-site backup (max 4 hours)
3. Update DNS to point to DR site
4. Verify all services (health checks)
5. Notify users of potential data loss (RPO window)

## Monitoring & Alerts

| Alert | Threshold | Action |
|-------|-----------|--------|
| Database backup failure | 1 missed backup | Page on-call engineer |
| Backup size anomaly | > 20% change | Investigate data growth |
| Redis memory usage | > 80% | Scale Redis cluster |
| Application error rate | > 1% | Investigate and rollback if needed |

## Testing Schedule

| Test | Frequency | Owner |
|------|-----------|-------|
| Database restore drill | Monthly | DevOps |
| Redis failover test | Quarterly | DevOps |
| Full DR simulation | Semi-annually | Engineering + DevOps |
| Backup integrity check | Weekly (automated) | CI/CD |

## Contacts

| Role | Responsibility |
|------|---------------|
| On-Call Engineer | First responder for incidents |
| Database Admin | Database restore and recovery |
| DevOps Lead | Infrastructure and deployment |
| Engineering Lead | Application-level recovery |
