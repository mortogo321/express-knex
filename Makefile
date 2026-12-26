.PHONY: setup lint test server up down smoke

setup:
	bun install --frozen-lockfile

lint:
	bun run lint
	bun run typecheck

# The tests use databases of their own
test:
	docker compose up --detach --wait db storage
	bun run test

server:
	docker compose up --detach --wait db storage
	bun run dev

up:
	docker compose up --build --detach --wait

down:
	docker compose down

# Needs the running stack: make up
smoke:
	bun run smoke
