#!/bin/bash
# Creates one database and one login role per service (service-owned data).
set -e
create() {
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<SQL
CREATE ROLE $1 LOGIN PASSWORD '$3';
CREATE DATABASE $2 OWNER $1;
SQL
}
create user_svc users_db "$USER_DB_PASSWORD"
create task_svc tasks_db "$TASK_DB_PASSWORD"
create notif_svc notifications_db "$NOTIF_DB_PASSWORD"
