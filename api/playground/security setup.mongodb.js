// MongoDB Playground
// Use Ctrl+Space inside a snippet or a string literal to trigger completions.

// The current database to use.
use('autoPortfolio')

db.file_whitelist.insertMany([
 { mimeType: 'image/jpeg' },
 { mimeType: 'image/png' },
 { mimeType: 'image/svg+xml' },
 { mimeType: 'application/pdf' },
 { mimeType: 'application/msword' },
])
db.folder_id_blacklist.insertMany([
 { folderId: '12vz71o4BRoRyNX97FooQQwJD7C5ws8RI' },
 { folderId: '1Lcx1EnydgL5NERfa1gXW9nqiXzfUPLWu' },
 { folderId: '1WIFxgeXYfjbUtd5t_ekrkV34IcACina_' },
 { folderId: '1VYSwc3dWbvL4_SF96sBIulgTSPnzjwXt' },
])
db.file_whitelist.createIndex({ mimeType: 1 }, { unique: true })
db.folder_id_blacklist.createIndex({ folderId: 1 }, { unique: true })
