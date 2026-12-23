// MongoDB Playground
// Use Ctrl+Space inside a snippet or a string literal to trigger completions.

// The current database to use.
use('autoPortfolio')
const dbName = 'autoPortfolioTest'
const mainCol = 'skills'
const foreignCol = 'list_categories'
db.getCollection(mainCol).aggregate([
 {
  $lookup: {
   from: foreignCol,
   localField: 'category',
   foreignField: 'name',
   as: 'category',
  },
 },
 {
  $unwind: {
   path: '$category',
  },
 },
 {
  $merge: {
   into: mainCol,
   whenMatched: 'merge',
   whenNotMatched: 'insert',
  },
 },
])
