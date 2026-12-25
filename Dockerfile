FROM oven/bun:1.4.5-alpine AS dependencies
WORKDIR /app
RUN mkdir /data && chown bun:bun /app /data && chmod 700 /data
COPY --chown=bun:bun . .
USER bun
RUN bun install --frozen-lockfile

FROM dependencies AS build
RUN bun build --compile --production --define process.env.DEV=false packages/cli/src/main.mts --outfile /app/psgmui

FROM dependencies AS migrations-build
RUN bun build --compile packages/migrations/src/main.mts --outfile /app/psgmc-migrations

FROM alpine:3.23 AS runtime
RUN apk add --no-cache ca-certificates libstdc++ libgcc \
    && mkdir /data && chown 1000:1000 /data && chmod 700 /data

FROM runtime AS migrations
COPY --from=migrations-build /app/psgmc-migrations /usr/local/bin/psgmc-migrations
ENTRYPOINT ["/usr/local/bin/psgmc-migrations"]
CMD ["init-secrets"]

FROM runtime AS cli
COPY --from=build /app/psgmui /usr/local/bin/psgmui
RUN ln -s psgmui /usr/local/bin/cli && ln -s psgmui /usr/local/bin/psgmc
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/psgmui"]
CMD ["interactive"]
