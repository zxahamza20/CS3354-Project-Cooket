import express from "express";
import webscrapeRouter from "./routes/webscrape.js";
import { getCatalog } from "./catalog/index.js";
import { closeBrowser } from "./scraper/extract.js";
import { aiEnabled, CHAT_MODEL } from "./ai/nvidia.js";

const app = express();
app.get("/health", (req, res) => {
  res.send("<h1>Healthy! :)</h1>");
});
app.use("/api/webscrape", webscrapeRouter);

const port = process.env.PORT || 3000; // You can use environment variables for port configuration
const catalog = getCatalog();
const server = app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
  console.log(aiEnabled() ? `AI agent on (${CHAT_MODEL})` : "AI agent off: NVIDIA_API_KEY is not set, searches use the non-AI path");
});
// Load the catalog now so the first search doesn't wait for it.
catalog.init().then(() => console.log(`Recipe catalog: ${catalog.size} recipes (${catalog.storeName})`));

// Close the shared headless browser when the server stops, so no Chromium process is left behind.
async function stop() {
  server.close();
  await closeBrowser();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
