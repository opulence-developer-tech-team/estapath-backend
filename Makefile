# estapath-backend/Makefile — shortcuts; every target is also an npm script or compose command.

.PHONY: up down logs test typecheck dev memory seed indexes migrate

up:          ## Everything (Mongo, Redis, API, worker, web) in Docker
	docker compose up --build

down:
	docker compose down

logs:
	docker compose logs -f api worker web

test:        ## Unit + API tests (in-memory replica set; no Docker needed)
	npm test

typecheck:
	npm run typecheck

dev:         ## API with reload, against MONGODB_URI in .env
	npm run dev

memory:      ## API on an in-memory database with demo data (no Docker)
	npm run dev:memory

seed:
	npm run seed

indexes:
	npm run db:sync-indexes

migrate:
	npm run db:migrate
