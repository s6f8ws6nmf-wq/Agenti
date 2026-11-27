const asar = require("@electron/asar"); const crypto = require("crypto");
console.log(crypto.createHash("sha256").update(asar.getRawHeader(process.argv[2]).headerString).digest("hex"));
