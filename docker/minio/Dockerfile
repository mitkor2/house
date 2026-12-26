# The project no longer publishes a minio/minio image, so the server is built from its Go module.
FROM golang:1.25-alpine AS build
ENV CGO_ENABLED=0 GOTOOLCHAIN=auto
RUN go install github.com/minio/minio@v0.0.0-20260212201848-7aac2a2c5b7c
FROM alpine:3
COPY --from=build /go/bin/minio /usr/bin/minio
ENTRYPOINT ["minio"]
