# Environment selection is `baseUrl` plus a `headers` option

The client picks production or stage purely through `baseUrl`, plus a client-level `headers` option that cannot override `Authorization`, `User-Agent` or `Content-Type`. The library knows nothing about any egress forwarder: callers who need one point `baseUrl` at it and add its headers. Stage-only APIs refuse the production host locally, before any request is sent.

## Considered Options

- An `environment: "stage" | "production"` switch: rejected because it would hard-code hosts and force the library to know about forwarders and proxies.
