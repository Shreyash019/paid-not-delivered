-- PostgreSQL runs this once, on its first start. Each app gets its own user
-- and database, and can't open the other one.
\getenv api_password API_DB_PASSWORD
\getenv provider_password PROVIDER_DB_PASSWORD

CREATE ROLE pnd LOGIN PASSWORD :'api_password';
CREATE DATABASE pnd OWNER pnd;
REVOKE ALL ON DATABASE pnd FROM PUBLIC;

CREATE ROLE fake_provider LOGIN PASSWORD :'provider_password';
CREATE DATABASE fake_provider OWNER fake_provider;
REVOKE ALL ON DATABASE fake_provider FROM PUBLIC;

REVOKE ALL ON DATABASE postgres FROM PUBLIC;
