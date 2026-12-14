# Activity route labels

On `training_activity`, `route_label` is an optional string of up to 80 characters with an empty-string default. Migration `0057_activity_route_label` leaves existing rides ungrouped. The existing activity-to-athlete relationship scopes route groups to one rider. The owner can set or clear a label on their cycling activities through the comparison route endpoint while training data consent is active.

Repeat comparisons group labels without regard to capitalization. A label belongs to the activity, so deleting the activity also removes its label. The endpoint stores the name the rider enters. GPS belongs to the ride timeline and remains separate from route grouping.

## Activity import context

Migration `0059_activity_import_context` adds the `import_context` JSON field to `training_activity`. Existing rides start with an empty object. FIT imports can store the creator manufacturer and device name, each limited to 80 characters, a FIT product ID, and up to 500 sorted, unique lap starts in elapsed seconds. Reuploading the original file refreshes those values on the existing ride. Wahoo summaries can store a fitness app ID and the provider's manual and edited flags. A Strava summary that replaces a Wahoo summary clears this context.

Ride details expose the stored context to the ride owner with training-data consent. It follows the activity's deletion and provider retention rules. File URLs, hardware serial numbers, sensor streams and GPS points are excluded. Recording-device information does not classify the ride's average power as measured or estimated.
