// MongoDB Playground
// Use Ctrl+Space inside a snippet or a string literal to trigger completions.

// The current database to use.
use('autoPortfolioTest')
db.skills.createIndex({ level: 1, levelNumber: 1 })
