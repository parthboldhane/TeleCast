import { createRoomServer } from './roomServer.js'

const port = Number(process.env.PORT ?? 3001)
const { httpServer } = createRoomServer()

httpServer.listen(port, () => {
  console.info(`TeleCast server listening on http://localhost:${port}`)
})

function shutDown() {
  httpServer.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5_000).unref()
}

process.on('SIGINT', shutDown)
process.on('SIGTERM', shutDown)
