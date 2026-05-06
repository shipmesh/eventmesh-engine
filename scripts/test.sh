#!/usr/bin/env bash
set -euo pipefail

if ! command -v bun >/dev/null 2>&1 && [[ -x "$HOME/.bun/bin/bun" ]]; then
	export PATH="$HOME/.bun/bin:$PATH"
fi

COMPOSE_FILE="docker-compose.test.yml"
PROJECT_NAME="shipme-test"

cleanup() {
	docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" down -v --remove-orphans 2>/dev/null
}

trap cleanup EXIT

echo "Starting test database and Redis..."
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" up -d --wait

echo "Running tests..."

# Collect test files, excluding eval tests (they require LLM API calls and run separately via test:eval)
TEST_FILES=()
while IFS= read -r f; do
	TEST_FILES+=("$f")
done < <(find ./server ./cli -name '*.test.ts' -not -name '*.eval.test.ts' -not -path '*/node_modules/*' | sort)

DATABASE_URL="postgres://postgres:postgres@localhost:5433/app_test" \
REDIS_URL="redis://localhost:6380" \
bun test "${TEST_FILES[@]}" "$@"
