FROM node:24-alpine
WORKDIR /app
COPY . .
RUN mkdir -p /app/data
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/index.js"]
