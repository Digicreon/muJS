# µJS (muJS) - Build targets
# https://mujs.org

SRC     = lib/mu.js
DIST    = dist/mu.min.js
ESM     = dist/mu.mjs
TERSER  = npx terser

# Version currently set in package.json
CURRENT = $(shell sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json)
# Shell command computing the SRI hash (sha384, base64, 64 characters) of the minified file
SRI     = openssl dgst -sha384 -binary $(DIST) | openssl base64 -A
# Local copy of the mujs.org website
SITE    ?= /home/http/Digicreon/www.mujs.org
# Published file, used to check the hash before updating the website
CDN     ?= https://cdn.jsdelivr.net/npm/@digicreon/mujs@$(CURRENT)/dist/mu.min.js

# sed expressions updating the version and the SRI hash in the <script> tags
# (the integrity attribute is expected on the line following the URL)
SED_VERSION = s|(@digicreon/mujs@)[0-9]+\.[0-9]+\.[0-9]+|\1$(CURRENT)|g
SED_HASH    = /@digicreon\/mujs@[0-9]/{n;s|sha384-[A-Za-z0-9+/]{64}|sha384-$$hash|;}

.PHONY: doc all clean dist test version _readme verify release _release_check publish site size check hash

# Default target: documentation
doc:
	@echo "$$(tput bold)Usage:$$(tput sgr0)"
	@echo "  make all       $$(tput dim)Build minified version of the µJS library.$$(tput sgr0)"
	@echo "  make dist      $$(tput dim)Create 'dist' directory and minify the µJS library$$(tput sgr0)."
	@echo "  make test      $$(tput dim)Run the tests on the source and minified files (needs Node.js 22+ and Chrome)$$(tput sgr0)."
	@echo "  make size      $$(tput dim)Display file sizes$$(tput sgr0)."
	@echo "  make check     $$(tput dim)Check what npm would publish$$(tput sgr0)."
	@echo "  make version VERSION=x.y.z"
	@echo "                 $$(tput dim)Set the version number, build, and update the README (version and SRI hash)$$(tput sgr0)."
	@echo "  make verify    $$(tput dim)Check that version numbers and SRI hashes are consistent$$(tput sgr0)."
	@echo "  make release VERSION=x.y.z"
	@echo "                 $$(tput dim)Full release: tests, version, git commit and tag, push, NPM publication, website$$(tput sgr0)."
	@echo "  make publish   $$(tput dim)Publish to NPM (builds, tests and verifies first)$$(tput sgr0)."
	@echo "  make site      $$(tput dim)Update version and SRI hash on the website (after publication)$$(tput sgr0)."
	@echo "  make clean     $$(tput dim)Clean generated files.$$(tput sgr0)"
	@echo "  make hash      $$(tput dim)Compute SRI hash.$$(tput sgr0)"

# Build minified version
all: dist

# Create dist directory and minify (classic script and ES module)
dist: $(DIST) $(ESM)

$(DIST): $(SRC)
	@mkdir -p dist
	$(TERSER) $(SRC) -o $(DIST) -c -m --comments false -f 'preamble="/* µJS (muJS) - mujs.org */"'
	@echo "Built $(DIST)"
	@make -s size

$(ESM): $(SRC)
	@mkdir -p dist
	{ cat $(SRC); echo 'export default mu;'; } | $(TERSER) --module -o $(ESM) -c -m --comments false -f 'preamble="/* µJS (muJS) - mujs.org */"'
	@echo "Built $(ESM)"

# Run the tests on the source file, then on the minified one
test: dist
	node --test --test-concurrency=4 test/*.test.js
	MU_FILE=$(DIST) node --test --test-concurrency=4 --test-reporter=dot test/*.test.js

# Display file sizes
size: $(DIST)
	@echo "---"
	@echo "Source:  $$(wc -c < $(SRC)) bytes"
	@echo "Min:     $$(wc -c < $(DIST)) bytes"
	@echo "Gzip:    $$(gzip -c $(DIST) | wc -c) bytes"

# Dry-run: check what npm would publish
check:
	npm pack --dry-run

# Set the version number everywhere in the project, build, and update the SRI hash
version:
	@echo "$(VERSION)" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$$' \
		|| { echo "Usage: make version VERSION=x.y.z" >&2; exit 1; }
	@sed -i -E 's/("version": *")[^"]*"/\1$(VERSION)"/' package.json
	@sed -i -E 's/(this\._VERSION = ")[^"]*"/\1$(VERSION)"/' $(SRC)
	@$(MAKE) -s dist
	@$(MAKE) -s _readme
	@$(MAKE) -s verify

# Internal: update version and SRI hash in the README
_readme: $(DIST)
	@hash=$$($(SRI)); \
	sed -i -E '$(SED_VERSION)' README.md && \
	sed -i -E "$(SED_HASH)" README.md

# Check that version numbers and SRI hashes are consistent
verify: $(DIST) $(ESM)
	@err=0; hash=$$($(SRI)); \
	fail() { echo "ERROR: $$1" >&2; err=1; }; \
	grep -qF 'this._VERSION = "$(CURRENT)"' $(SRC) || fail "$(SRC): version is not $(CURRENT)"; \
	grep -qF '_VERSION="$(CURRENT)"' $(DIST) || fail "$(DIST): version is not $(CURRENT)"; \
	grep -qF '_VERSION="$(CURRENT)"' $(ESM) || fail "$(ESM): version is not $(CURRENT)"; \
	grep -q '@digicreon/mujs@[0-9]' README.md || fail "README.md: no version found"; \
	grep -oE '@digicreon/mujs@[0-9.]+[0-9]' README.md | grep -qvxF '@digicreon/mujs@$(CURRENT)' \
		&& fail "README.md: version is not $(CURRENT)"; \
	grep -q 'sha384-' README.md || fail "README.md: no SRI hash found"; \
	grep -oE 'sha384-[A-Za-z0-9+/]+' README.md | grep -qvxF "sha384-$$hash" \
		&& fail "README.md: wrong SRI hash (expected: sha384-$$hash)"; \
	[ $$err -eq 0 ] && echo "Version $(CURRENT): OK (sha384-$$hash)"

# Full release of a new version: checks, tests, version, confirmation, git commit
# and tag (whose message lists the commits since the previous tag), push, npm
# publication, and update of the website (its commit and deployment are manual).
release: _release_check
	@$(MAKE) -s version VERSION=$(VERSION)
	@$(MAKE) -s test
	@git --no-pager diff --stat
	@printf "Commit, tag, push and publish version $(VERSION)? [y/N] "; read -r answer; [ "$$answer" = "y" ] \
		|| { echo "Aborted. The changed files are kept (git restore . to cancel)." >&2; exit 1; }
	@log=$$(git log --format=%s "$$(git describe --tags --abbrev=0)..HEAD") && \
	{ git diff --quiet || git commit -q -a -m "Version $(VERSION)."; } && \
	git tag -a "$(VERSION)" -m "$${log:-Version $(VERSION).}"
	git push --atomic origin main "$(VERSION)"
	npm publish
	@echo "Waiting for the CDN..."; i=0; \
	until curl -fsSL -o /dev/null "$(subst @$(CURRENT)/,@$(VERSION)/,$(CDN))" 2> /dev/null; do \
		i=$$((i + 1)); [ $$i -lt 30 ] || { echo "ERROR: not on the CDN yet. Run 'make site' later." >&2; exit 1; }; \
		sleep 10; \
	done
	@$(MAKE) -s site

# Internal: check that a release is possible
_release_check:
	@echo "$(VERSION)" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$$' \
		|| { echo "Usage: make release VERSION=x.y.z" >&2; exit 1; }
	@[ $$(( $$(echo "$(VERSION)" | cut -d. -f2) % 2 )) -eq 0 ] \
		|| { echo "ERROR: odd minor versions are not stable" >&2; exit 1; }
	@[ "$$(git rev-parse --abbrev-ref HEAD)" = "main" ] \
		|| { echo "ERROR: not on the main branch" >&2; exit 1; }
	@[ -z "$$(git status --porcelain)" ] \
		|| { echo "ERROR: uncommitted changes" >&2; exit 1; }
	@git fetch -q origin main && git merge-base --is-ancestor origin/main HEAD \
		|| { echo "ERROR: the branch is behind origin/main" >&2; exit 1; }
	@[ -z "$$(git ls-remote --tags origin "refs/tags/$(VERSION)")" ] && ! git rev-parse -q --verify "refs/tags/$(VERSION)" > /dev/null \
		|| { echo "ERROR: tag $(VERSION) already exists" >&2; exit 1; }
	@npm whoami > /dev/null 2>&1 \
		|| { echo "ERROR: not logged in to npm (npm login)" >&2; exit 1; }

# Publish to npm (builds, tests and verifies first)
publish: test verify
	npm publish

# Update version and SRI hash on the website. To be run after publication:
# the published file must be available on the CDN, with the expected hash.
site: verify
	@[ -d "$(SITE)" ] || { echo "ERROR: website not found: $(SITE) (use SITE=/path)" >&2; exit 1; }
	@hash=$$($(SRI)); \
	[ "$$(curl -fsSL '$(CDN)' | openssl dgst -sha384 -binary | openssl base64 -A)" = "$$hash" ] \
		|| { echo "ERROR: $(CDN) is unavailable or differs from $(DIST)" >&2; exit 1; }; \
	cd "$(SITE)" && \
	sed -i -E '$(SED_VERSION)' templates/documentation/__invoke.tpl www/llms-install.md && \
	sed -i -E "$(SED_HASH)" templates/documentation/__invoke.tpl www/llms-install.md && \
	sed -i -E -e 's|^(Current version: \*\*)[0-9.]+|\1$(CURRENT)|' \
		-e "s|^\`[A-Za-z0-9+/]{64}\`|\`$$hash\`|" www/llms-install.md && \
	echo "Website updated to version $(CURRENT)"

# Clean generated files
clean:
	rm -rf dist

# Compute the SHA384 hash
hash: dist
	@echo "sha384-$$($(SRI))"

