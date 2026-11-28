FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl wget file git unzip xz-utils build-essential pkg-config \
      libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf \
      openjdk-17-jdk-headless \
    && apt-get clean && find /var/lib/apt/lists -type f -delete

# Node 24
RUN curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && apt-get clean && find /var/lib/apt/lists -type f -delete

# Rust: toolchain in /opt/rustup, binaries in /opt/cargo/bin
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable \
    && /opt/cargo/bin/rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android \
    && chmod -R a+rX /opt/rustup /opt/cargo

# Android SDK + NDK
ENV ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
ARG CMDLINE_TOOLS=11076708
ARG ANDROID_PLATFORM=36
ARG BUILD_TOOLS=36.0.0
ARG NDK_VERSION=27.2.12479018
RUN mkdir -p $ANDROID_HOME/cmdline-tools && cd /tmp \
    && curl -fsSL -o cmdtools.zip https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS}_latest.zip \
    && unzip -q cmdtools.zip && mv cmdline-tools $ANDROID_HOME/cmdline-tools/latest && rm cmdtools.zip \
    && (yes | $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --licenses >/dev/null || true) \
    && $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager "platform-tools" "platforms;android-${ANDROID_PLATFORM}" "build-tools;${BUILD_TOOLS}" "ndk;${NDK_VERSION}" \
    && chmod -R a+rwX $ANDROID_HOME
ENV NDK_HOME=/opt/android-sdk/ndk/${NDK_VERSION}
ENV PATH=/opt/cargo/bin:/opt/android-sdk/build-tools/${BUILD_TOOLS}:/opt/android-sdk/cmdline-tools/latest/bin:$PATH

# Cache locations: named volumes are mounted here; world-writable so any --user works.
RUN mkdir -p /cache/cargo /cache/gradle /cache/npm /cache/target /cache/home && chmod -R 777 /cache
ENV HOME=/cache/home GRADLE_USER_HOME=/cache/gradle npm_config_cache=/cache/npm CARGO_TARGET_DIR=/cache/target
# registry/git cache goes to the volume; installed binaries stay in /opt/cargo/bin
ENV CARGO_HOME=/cache/cargo
WORKDIR /app
