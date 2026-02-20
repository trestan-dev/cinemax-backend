require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const { GoogleGenAI } = require("@google/genai");
const { ExpressPeerServer } = require('peer'); // Changed to Express version

const app = express();
app.use(cors());
app.use(express.json());

const TMDB_KEY = process.env.TMDB_KEY;
const GEMINI_KEY = process.env.GEMINI_API_KEY;

const ai = new GoogleGenAI({ apiKey: GEMINI_KEY });

app.get('/', (req, res) => {
    res.send('CinemaX Backend is Online and Tunneling! 🚀');
});

// 1. CREATE THE HTTP SERVER MANUALLY
const server = app.listen(process.env.PORT || 3000, () => {
    console.log(`CinemaX Backend & Live Sync running on port ${process.env.PORT || 3000}`);
});

// 2. ATTACH PEERSERVER TO THE SAME SERVER
const peerServer = ExpressPeerServer(server, {
    debug: true,
    path: '/' 
});

// Use it as middleware
app.use('/peerjs', peerServer);

let activeUsers = 0;

peerServer.on('connection', (client) => {
    activeUsers++;
    console.log(`User connected! ID: ${client.id} | Total: ${activeUsers}`);
});

peerServer.on('disconnect', (client) => {
    activeUsers--;
    console.log(`User left. ID: ${client.id} | Total: ${activeUsers}`);
});

// --- NEW ROUTE: Check Live Users from App ---
app.get('/api/live/stats', (req, res) => {
    res.json({ activeUsers });
});


// 1. ROUTE: Trending
app.get('/api/movies/trending', async (req, res) => {
    try {
        const region = req.query.region || 'PH';
        const response = await axios.get(`https://api.themoviedb.org/3/trending/all/day?api_key=${TMDB_KEY}&region=${region}`);
        res.json(response.data);
    } catch (error) { res.status(500).json({ error: 'TMDB Trending Failed' }); }
});

// 2. ROUTE: Discover
app.get('/api/movies/discover', async (req, res) => {
    try {
        const { type, page, with_genres, with_origin_country } = req.query;
        const dateParam = type === 'movie' ? 'primary_release_date' : 'first_air_date';
        let url = `https://api.themoviedb.org/3/discover/${type}?api_key=${TMDB_KEY}&page=${page}&sort_by=popularity.desc`;
        if (with_genres) url += `&with_genres=${with_genres}`;
        if (with_origin_country) url += `&with_origin_country=${with_origin_country}`;
        if (req.query[`${dateParam}.gte`]) url += `&${dateParam}.gte=${req.query[`${dateParam}.gte`]}`;
        if (req.query[`${dateParam}.lte`]) url += `&${dateParam}.lte=${req.query[`${dateParam}.lte`]}`;
        const response = await axios.get(url);
        res.json(response.data);
    } catch (error) { res.status(500).json({ error: 'TMDB Discover Failed' }); }
});

// 3. ROUTE: Search
app.get('/api/movies/search', async (req, res) => {
    try {
        const { type, query, page } = req.query;
        const url = `https://api.themoviedb.org/3/search/${type}?api_key=${TMDB_KEY}&query=${encodeURIComponent(query)}&page=${page}`;
        const response = await axios.get(url);
        res.json(response.data);
    } catch (error) { res.status(500).json({ error: 'TMDB Search Failed' }); }
});

// 4. ROUTE: Top Rated
app.get('/api/movies/top_rated', async (req, res) => {
    try {
        const { type, page } = req.query;
        const response = await axios.get(`https://api.themoviedb.org/3/${type || 'movie'}/top_rated?api_key=${TMDB_KEY}&page=${page || 1}`);
        res.json(response.data);
    } catch (error) { res.status(500).json({ error: 'TMDB Top Rated Failed' }); }
});

// 5. ROUTE: External IDs (for IMDB ID lookup)
app.get('/api/movies/external_ids', async (req, res) => {
    try {
        const { type, id } = req.query;
        const response = await axios.get(`https://api.themoviedb.org/3/${type || 'movie'}/${id}/external_ids?api_key=${TMDB_KEY}`);
        res.json(response.data);
    } catch (error) { res.status(500).json({ error: 'TMDB External IDs Failed' }); }
});

// 5. UPDATED ROUTE: AI Chat (Gemini 1.5 Flash)
app.post('/api/ai/chat', async (req, res) => {
    try {
        const { messages } = req.body;

        // Map roles and ensure first message is 'user'
        let contents = messages.map(m => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
        }));

        while (contents.length > 0 && contents[0].role !== 'user') {
            contents.shift();
        }

        // --- FALLBACK LOGIC START ---
        const modelsToTry = ["gemini-3-flash-preview", "gemini-2.0-flash", "gemini-1.5-flash"];
        let lastError = null;

        for (const modelName of modelsToTry) {
            try {
                const response = await ai.models.generateContent({
                    model: modelName,
                    contents: contents,
                    config: {
                        thinkingConfig: { thinkingLevel: "high" },
                        systemInstruction: `You are the CinemaX AI Assistant. You help users discover movies and series. Keep responses brief, friendly, and focused on cinema. The current server date and time is: ${new Date().toLocaleString('en-PH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Manila' })}. Always use this date/time to answer time-sensitive questions accurately. You can reference TMDB for latest movie trends and releases.`
                    }
                });
                
                // If success, return response and exit loop
                return res.json({ reply: response.text });
            } catch (error) {
                lastError = error;
                // If 503 (Busy) or 429 (Rate Limit), continue to next model
                if (error.status === 503 || error.status === 429) {
                    console.warn(`Model ${modelName} busy. Trying fallback...`);
                    continue;
                }
                // For other errors, break and show them
                break;
            }
        }
        // --- FALLBACK LOGIC END ---

        console.error("All AI Models Failed:", lastError);
        res.status(503).json({ error: 'AI models are currently overloaded. Please try again later.' });
    } catch (error) {
        console.error("General AI Route Error:", error);
        res.status(500).json({ error: 'AI processing failed.' });
    }
});