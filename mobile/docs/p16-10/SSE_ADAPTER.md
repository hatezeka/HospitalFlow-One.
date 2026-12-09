# Adapteri SSE

SSE përdor bearer dhe spitalin e verifikuar, `Accept: text/event-stream` dhe `Last-Event-ID` vetëm nga cursor-i opak i rakorduar. Anulimi i lidhjes ndërpret edhe pritjen për token. Mbikëqyrësit, backoff, Retry-After, rate limit dhe snapshot-i autoritativ ruhen nga P16.09. Foreground hap stream pas riverifikimit të kontekstit. Background, ndërrimi i spitalit dhe logout anulojnë lidhjen. W70 dhe W71 përdorin stream HTTP real në loopback me evente sintetike. [Kontrata P15](../../contracts/narrative/P15-9e1367c/docs/architecture/realtime-integration-contracts.md)
