COMPOSE := docker compose --project-directory single

.PHONY: up down logs verify migrate

up:
	$(COMPOSE) -f single/docker-compose.dev.yml up --build

down:
	$(COMPOSE) -f single/docker-compose.dev.yml down

logs:
	$(COMPOSE) -f single/docker-compose.dev.yml logs --follow

migrate:
	$(COMPOSE) -f single/docker-compose.dev.yml run --rm migrate

verify:
	./scripts/verify.sh
