module.exports = {
  preset: '@react-native/jest-preset',
  testPathIgnorePatterns: ['/node_modules/', '/\\.tooling/'],
  modulePathIgnorePatterns: ['<rootDir>/.tooling/'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@noble/hashes)/)',
  ],
};
