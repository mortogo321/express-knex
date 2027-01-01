# Express Knex

[![CI](https://github.com/mortogo321/express-knex/actions/workflows/ci.yml/badge.svg)](https://github.com/mortogo321/express-knex/actions/workflows/ci.yml)
[![Node 26](https://img.shields.io/badge/node-26-5fa04e.svg)](https://nodejs.org/)
[![Express 5](https://img.shields.io/badge/express-5-000000.svg)](https://expressjs.com/)
[![Knex 3](https://img.shields.io/badge/knex-3-d26b38.svg)](https://knexjs.org/)
[![MySQL 9](https://img.shields.io/badge/mysql-9-4479a1.svg)](https://www.mysql.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

An API for products with photos. Everyone can look at all products. Who signs up can add some, and
change only their own.

Built with Express, Knex, MySQL, Firebase Storage and TypeScript.

## Architecture

```mermaid
flowchart LR
    client(["Client<br>browser, app or curl"]) <-->|":3000"| server["Express<br>logins, products, documentation"]
    server <-->|"Knex"| db[("MySQL<br>users, sessions, products")]
    server <--> storage[("Firebase Storage<br>photos")]
```

- **Works without Firebase:** Docker Compose also starts a small server that stands in for Firebase
  Storage. With the key of a Firebase project, the photos go there instead.
- **Photos:** the server looks at the file itself to see if it is a photo, because a request can claim
  anything. It also sends the photos, so nobody else needs access to the bucket.
- **Logins:** the client gets a random token, and sends it with each request. MySQL only has a hash of
  it. A session ends after 7 days, and logging out ends it at once.
- **Passwords:** the server only saves a hash (Argon2id), and allows 10 tries per minute from one
  address.
- **Your own products only:** the API gets the user from the session, never from the request. If a
  product belongs to somebody else, it says that you have no such product.
- **One set of rules:** the code says what a value must look like, for example in
  [products.ts](src/products.ts). Zod checks every request with these rules, and they are also in the
  documentation of the API.

## Quick start

Needs Docker 25 or newer with Compose, and `make`.

```bash
make up      # build and start everything
```

Open http://localhost:3000 to read the documentation and to try the API in the browser. For the
endpoints with a lock, create a user first, and put the token from the answer into **Authorize**.
`make down` stops everything and keeps the data.

## API

| Endpoint                       | Login | What it does                                                               |
| ------------------------------ | ----- | -------------------------------------------------------------------------- |
| `POST /api/users`              |       | Creates a user, and logs in                                                |
| `POST /api/session`            |       | Logs in                                                                    |
| `GET /api/session`             | yes   | Shows who is logged in                                                     |
| `DELETE /api/session`          | yes   | Logs out                                                                   |
| `GET /api/products`            |       | Lists 20 products, the newest first. `next` is the address of the next 20. |
| `POST /api/products`           | yes   | Adds a product                                                             |
| `GET /api/products/{id}`       |       | Shows a product                                                            |
| `PATCH /api/products/{id}`     | yes   | Changes your product                                                       |
| `DELETE /api/products/{id}`    | yes   | Deletes your product and its photo                                         |
| `GET /api/products/{id}/photo` |       | Shows the photo                                                            |
| `PUT /api/products/{id}/photo` | yes   | Saves a photo of your product, or replaces it                              |
| `GET /health`                  |       | Shows that the server and MySQL are running                                |

With `curl`, sign up first:

```bash
curl http://localhost:3000/api/users --json '{"username": "ann", "password": "at least 8 characters"}'
```

Then add a product with the token from the answer, and a photo with the `id` of the product, here `1`:

```bash
TOKEN=the-token-from-the-answer
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/products --json '{"sku": "RING-1", "name": "Silver ring", "price": "49.90"}'
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/products/1/photo -H "Content-Type: image/jpeg" --upload-file ring.jpg
curl http://localhost:3000/api/products
```

Errors are JSON, with the reason in `error`:

| Status | Reason                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------- |
| 400    | The body is not JSON, or the address is not valid                                                 |
| 401    | You are not logged in, or the username or the password is wrong                                   |
| 404    | There is no such product, it has no photo, or you want to change one of somebody else             |
| 409    | The username is taken, you already have a product with this SKU, or you already have 100 products |
| 413    | The photo is larger than 5 MB                                                                     |
| 415    | The photo is not a JPEG, PNG or WebP image                                                        |
| 422    | A value is missing or not valid. `details` says which one.                                        |
| 429    | Too many tries to log in or sign up. Wait a minute.                                               |
| 500    | Something in the server does not work, for example the database. The log has the reason.          |

## Settings

All of them are optional. Docker Compose and `make server` read them from a file `.env` next to
[docker-compose.yml](docker-compose.yml). The deploy job in [ci.yml](.github/workflows/ci.yml) fills
them from the variables and secrets of the GitHub repository.

| Variable       | Default                            | Meaning                                                                                                  |
| -------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | `mysql://root@localhost:3306/shop` | Address and name of the database. In Docker Compose, the default is its own container.                   |
| `FIREBASE_KEY` |                                    | Key of a Firebase project, see below                                                                     |
| `PHOTO_BUCKET` | `photos`                           | Name of the bucket for the photos                                                                        |
| `STORAGE_URL`  | `http://localhost:4443`            | Address of the server that stands in for Firebase Storage. Docker Compose always uses its own container. |
| `PORT`         | `3000`                             | Port of the server. In Docker Compose, the one on your computer.                                         |
| `HOST`         | `localhost`                        | Address where the server listens. The Docker image sets it to `0.0.0.0`.                                 |
| `TRUST_PROXY`  |                                    | Addresses of the proxies in front of the server, see below                                               |

### Firebase Storage

1. Create a project in the [Firebase console](https://console.firebase.google.com/), and a bucket under
   **Databases & Storage > Storage**. Firebase asks for the Blaze plan for this. The security rules can
   refuse everyone, because the server uses its key.
2. Under **Settings > Service accounts**, click **Generate New Private Key** to get a JSON file.
3. Put the name of the bucket, without `gs://`, and the whole JSON file into `.env`. The file needs
   single quotes around it:

```
PHOTO_BUCKET=your-project.firebasestorage.app
FIREBASE_KEY='{
  "type": "service_account",
  ...
}'
```

The key gives access to your Firebase project, so keep it secret. Photos that you saved before do not
move to Firebase.

## Good to know

- **You need HTTPS to put it online.** Without it, others can read the passwords and tokens on their
  way. Use a proxy like Caddy or nginx, and set `TRUST_PROXY` to its address, or to `uniquelocal` for
  all private networks, which includes those of Docker. Then the limit of 10 tries counts for each
  visitor. Without `TRUST_PROXY`, all visitors count as one.
- **The MySQL of Docker Compose has no password.** Its port is only open on your own computer. For
  another MySQL, put the user and the password into `DATABASE_URL`. The database must exist. The
  server creates the tables when it starts.
- **Pages of other websites cannot use the API**, because browsers do not let them. Serve your page and
  the API at the same address, for example with a proxy.
- **Nobody can reset a password.** The server knows no email addresses, so it cannot send a link.
- **A price is a text.** `"49.90"` keeps every cent. A number does not always. The API knows no
  currencies.

## Development

Needs [Node](https://nodejs.org/) 26, [Bun](https://bun.sh/), Docker and `make`. Bun installs the
packages and starts the scripts. Node runs the server and the tests. It reads the TypeScript files as
they are, so nothing gets built.

```bash
make setup    # install the dependencies
make server   # the API on port 3000, restarts after a change
make lint     # Biome and TypeScript
make test     # starts MySQL and the storage
make smoke    # checks a stack started with make up
```

`make server` uses the same port as `make up`, so stop that one first with `make down`.

```
migrations/       The tables
src/
  main.ts         Starts the server
  app.ts          Puts everything together, and answers errors
  users.ts        Signing up, logging in and out
  products.ts     Products and their photos
  photos.ts       Opens the bucket, and finds out the type of a photo
  database.ts     Connects to MySQL, and says what is in the tables
  openapi.ts      The documentation of the API
  passwords.ts    Argon2id
test/smoke.ts     Uses the running API like a visitor does
```

The tests use a real MySQL, with databases of their own, and the server that stands in for Firebase
Storage. CI also builds the image, starts it, signs up, and adds a product with a photo.

MySQL stays on version 9.7, which is the LTS version.

## License

MIT, see [LICENSE](LICENSE).
