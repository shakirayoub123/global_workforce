import base from '@workforce/config/eslint/base';
import { globalIgnores } from 'eslint/config';

export default [...base, globalIgnores(['src/schema.ts'])];
