import { app } from './app';

const PORT = Number(process.env.PORT || 4000);

const server = app.listen(PORT, () => {
  console.log(JSON.stringify({ level: 'info', msg: `RouteSphere API listening on http://localhost:${PORT}` }));
});

function shutdown() {
  console.log(JSON.stringify({ level: 'info', msg: 'Graceful shutdown initiated' }));
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
