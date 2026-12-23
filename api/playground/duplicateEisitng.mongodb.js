// Define source database and collection
const sourceDB = db.getSiblingDB('autoPortfolioTest')
const sourceCol = sourceDB.getCollection('journey')

// Define target database and collection (doesn't exist yet)
const targetDB = db.getSiblingDB('autoPortfolio')
const targetCol = targetDB.getCollection('journey')

// Copy all documents from source to target
sourceCol.find().forEach(doc => {
 targetCol.insertOne(doc)
})
