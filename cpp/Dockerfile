FROM debian:trixie-slim AS build

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates cmake make g++ libboost-system-dev libboost-json-dev libssl-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src
COPY cpp/CMakeLists.txt ./cpp/CMakeLists.txt
COPY cpp/server.cpp ./cpp/server.cpp
RUN cmake -S cpp -B build -DCMAKE_BUILD_TYPE=Release \
    && cmake --build build --parallel 2

FROM debian:trixie-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates libboost-system1.83.0 libboost-json1.83.0 libssl3t64 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home /nonexistent --shell /usr/sbin/nologin elawamy

WORKDIR /app
COPY --from=build /src/build/elawamy-realtime /app/elawamy-realtime
USER elawamy
EXPOSE 10000
CMD ["/app/elawamy-realtime"]
