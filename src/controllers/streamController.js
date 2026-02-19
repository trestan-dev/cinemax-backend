const fs = require('fs');
const path = require('path');
const dbPath = path.join(__dirname, '../models/MovieDB.json');

exports.getMovies = (req, res) => {
    const movies = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    res.json(movies.filter(m => m.isSafe));
};
