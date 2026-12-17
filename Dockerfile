FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim AS local-model
ARG NEXUS_STAGING_LOCAL_MODEL=false
RUN mkdir -p /opt/nexus-model && \
    if [ "$NEXUS_STAGING_LOCAL_MODEL" = "true" ]; then \
        apt-get update && apt-get install -y --no-install-recommends ca-certificates curl cmake g++ make && \
        curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' https://huggingface.co/lmstudio-community/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf -o /opt/nexus-model/model.gguf && \
        echo 'bda484992f9655d22504b14e57985257fa6a86937c61f957cf99c10a3bcae169  /opt/nexus-model/model.gguf' | sha256sum -c - && \
        curl --fail --silent --show-error --location https://github.com/ggml-org/llama.cpp/archive/refs/tags/b13105.tar.gz -o /tmp/llama.tar.gz && \
        mkdir /tmp/llama && tar -xzf /tmp/llama.tar.gz --strip-components=1 -C /tmp/llama && \
        cmake -S /tmp/llama -B /tmp/llama/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF && \
        cmake --build /tmp/llama/build --target llama-server --parallel 2 && \
        install /tmp/llama/build/bin/llama-server /opt/nexus-model/llama-server && \
        /opt/nexus-model/llama-server --version; \
    fi

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=local-model /opt/nexus-model/ /opt/nexus-model/
COPY backend ./backend
COPY staging/boot.js ./staging/boot.js
ENV NEXUS_CLOUD_STAGING=true NODE_ENV=production PORT=8080
ENV NEXUS_MODEL_EXECUTABLE=/opt/nexus-model/llama-server NEXUS_MODEL_WEIGHTS=/opt/nexus-model/model.gguf
USER node
EXPOSE 8080
CMD ["node", "staging/boot.js"]
