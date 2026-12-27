import { createDatabase, createLocalDatabase } from '@tinacms/datalayer';
// mongodb-level ships CJS without a named-export ESM wrapper, so destructure
// from the default import (also keeps tsx/Node happy outside esbuild).
import mongoLevel from 'mongodb-level';
import { GitHubProvider } from 'tinacms-gitprovider-github';

const MongodbLevel = mongoLevel.MongodbLevel;

const branch = process.env.GITHUB_BRANCH || 'main';
// Defaults to local (in-memory + filesystem) development; the self-hosted
// container forces TINA_PUBLIC_IS_LOCAL=false so edits commit to GitHub.
const isLocal = process.env.TINA_PUBLIC_IS_LOCAL !== 'false';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export default isLocal
  ? createLocalDatabase()
  : createDatabase({
      gitProvider: new GitHubProvider({
        owner: requireEnv('GITHUB_OWNER'),
        repo: requireEnv('GITHUB_REPO'),
        branch,
        token: requireEnv('GITHUB_PERSONAL_ACCESS_TOKEN')
      }),
      databaseAdapter: new MongodbLevel({
        mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017',
        dbName: process.env.DB_DATABASE_NAME || 'tinacms',
        collectionName: process.env.DB_COLLECTION_NAME || 'tinacms-db'
      }),
      namespace: branch
    });
