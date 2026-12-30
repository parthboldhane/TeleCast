import { createRoomServer } from './roomServer.js'

const port = Number(process.env.PORT ?? 3001)
const { httpServer } = createRoomServer()

httpServer.listen(port, '0.0.0.0', () => {
  console.info(`TeleCast server listening on 0.0.0.0:${port}`)
})

function shutDown() {
  httpServer.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5_000).unref()
}

process.on('SIGINT', shutDown)
process.on('SIGTERM', shutDown)
