# Build stage
FROM maven:3.9.6-eclipse-temurin-21-alpine AS build
WORKDIR /app
COPY pom.xml .
RUN mvn dependency:go-offline -B
COPY src ./src
RUN mvn clean package -DskipTests

# Runtime stage
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app

RUN addgroup -g 1000 -S appgroup \
    && adduser -u 1000 -S appuser -G appgroup \
    && mkdir -p /app/data/evidence/enrolled_faces /app/data/evidence/question_bank_pdfs \
    && chown -R appuser:appgroup /app

COPY --from=build --chown=appuser:appgroup /app/target/viva-control-plane-*.jar /app/app.jar

USER appuser

ENV SERVER_PORT=8080 \
    STRICT_OFFLINE_MODE=true \
    EVIDENCE_STORAGE_PATH=/app/data/evidence \
    JAVA_OPTS="-XX:+UseContainerSupport -XX:MaxRAMPercentage=70.0 -XX:InitialRAMPercentage=30.0"

EXPOSE 8080

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
