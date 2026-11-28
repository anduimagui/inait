import { Schema } from "effect"

// ssh === undefined/null means "this machine" — no remote target.
export class Device extends Schema.Class<Device>("Device")({
  slug: Schema.String.pipe(Schema.pattern(/^[a-z0-9-]+$/, { identifier: "Slug" })),
  name: Schema.String,
  ssh: Schema.optionalWith(Schema.String, { nullable: true, as: "Option" }),
  t3Port: Schema.optionalWith(Schema.Number, { as: "Option" }),
  herdrSession: Schema.optionalWith(Schema.String, { as: "Option" }),
  // base dir on the remote where repos mirror ~/Documents/GitHub locally
  remoteBase: Schema.optionalWith(Schema.String, { as: "Option" }),
}) {}

export class DevicesFile extends Schema.Class<DevicesFile>("DevicesFile")({
  devices: Schema.Array(Device),
}) {}
