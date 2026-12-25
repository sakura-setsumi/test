FROM eclipse-temurin:17-jdk
WORKDIR /app
COPY Studio.java index.html app.js ./
RUN javac -encoding UTF-8 Studio.java
USER 10001
EXPOSE 8080
CMD ["java","Studio"]
