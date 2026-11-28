# The init script is baked in rather than bind-mounted, so it also works where Docker cannot
# mount the repository folder. It only runs when the data volume is empty.
FROM postgres:16
COPY init-webhooks-db.sql /docker-entrypoint-initdb.d/
