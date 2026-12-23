// The request being answered, for code far from the route (engine/providerAlerts.js says which user hit a problem).
const { AsyncLocalStorage } = require("async_hooks");
const store = new AsyncLocalStorage();

const middleware = (req, res, next) => store.run(req, next);
const currentUserEmail = () => { const req = store.getStore(); return (req && req.user && req.user.email) || ""; };

module.exports = { middleware, currentUserEmail };
