/* global use, db */
// MongoDB Playground
// Use Ctrl+Space inside a snippet or a string literal to trigger completions.
const database = 'autoPortfolioTest'
const collection = 'journey'
// The current database to use.
use(database)
db.getCollection(collection).drop()
// Create a new collection.
db.createCollection(collection)
db.getCollection(collection).insertMany([
 { year: '2021', content: 'Started working as QA Tester.' },
 { year: '2021', content: 'Started learning to read UML diagrams.' },
 { year: '2021', content: 'Finished Udemy online course on UML.' },
 {
  year: '2021',
  content: 'Started youtube online course on Postman.',
 },
 { year: '2021', content: 'Started using Postman for testing.' },
 { year: '2021', content: 'Finished Udemy course on Soap UI.' },
 { year: '2021', content: 'Started Udemy course on Soap UI.' },
 { year: '2021', content: 'Was taught to work with TFS.' },
 { year: '2021', content: 'Started writing testcases in TFS.' },
 { year: '2021', content: 'Started learning JavaScript.' },
 { year: '2022', content: 'Started automating BE test in Postman.' },
 { year: '2023', content: 'Ended Udemy online course in JavaScript.' },
 {
  year: '2024',
  content: 'Learned automating E2E tests using Cypress.',
 },
 {
  year: '2024',
  content: 'Started using Cypress for automating E2E tests.',
 },
 {
  year: '2025',
  content: 'Started studying for ISTQB Foundation Level 4.0 Certification.',
 },
 {
  year: '2025',
  content: 'Gained ISTQB Foundation Level 4.0 Certification on 14.2.2025.',
 },
 { year: '2025', content: 'Started learning Typescript in July.' },
 { year: '2025', content: 'Finished learning Typescript in July.' },
 { year: '2025', content: 'Started learning for pl-900 in mid July.' },
 {
  year: '2025',
  content:
   'Gained Microsoft Certified: Power Platform Fundamentals Certification in October.',
 },
])
db.skills.find().pretty()
