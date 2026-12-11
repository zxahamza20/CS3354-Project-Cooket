import { fileURLToPath } from "node:url";
import express from "express";
import favoritesRouter from "./routes/favorites.js";
import webscrapeRouter from "./routes/webscrape.js";

const app = express();
app.get("/health", (req, res) => {
  res.send("<h1>Healthy! :)</h1>");
});
app.use("/api/webscrape", webscrapeRouter);
app.use("/api/favorites", favoritesRouter);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found" });
});

// Serve the Vite build when it is present, using the same origin as the API.
const frontendDist = fileURLToPath(new URL("../frontend/dist/", import.meta.url));
app.use(express.static(frontendDist));
app.get("/recipes", (_req, res) => res.sendFile("index.html", { root: frontendDist }));

const port = process.env.PORT || 3000; // You can use environment variables for port configuration
app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
