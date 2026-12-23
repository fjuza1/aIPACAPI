use('autoPortfolioTest')
const projects = db.getCollection('projects').find().toArray()
printjson(projects)
