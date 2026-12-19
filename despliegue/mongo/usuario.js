// Se ejecuta solo la primera vez. La aplicación no usa la cuenta de administración.
db.getSiblingDB('certify').createUser({
  user: 'certificados', pwd: process.env.MONGO_APP_PASSWORD, roles: [{ role: 'readWrite', db: 'certify' }],
});
