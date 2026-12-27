#!/usr/bin/env node

const { runMigrate } = require('./migrate-vector-icons');

const HELP = `react-native-iconify <command>

Commands:
  migrate [paths...] [--write]   Replace @expo/vector-icons with IconifyIcon.
                                 Only lists the changes unless --write is given.
`;

async function main() {
  const [command, ...args] = process.argv.slice(2);

  if (command === 'migrate') {
    const unknown = args.find((arg) => arg.startsWith('-') && arg !== '--write');
    if (unknown) {
      throw new Error(`Unknown option ${unknown}\n\n${HELP}`);
    }
    await runMigrate({
      paths: args.filter((arg) => arg !== '--write'),
      write: args.includes('--write'),
    });
    return;
  }

  console.log(HELP);
  if (command && command !== 'help' && command !== '--help') {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
