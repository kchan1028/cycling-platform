# Activity route labels

On `training_activity`, `route_label` is an optional string of up to 80 characters with an empty-string default. Migration `0055_activity_route_label` leaves existing rides ungrouped. The existing activity-to-athlete relationship scopes route groups to one rider. The owner can set or clear a label on their cycling activities through the comparison route endpoint while training data consent is active.

Repeat comparisons group labels without regard to capitalization. A label belongs to the activity, so deleting the activity also removes its label. The endpoint stores the name the rider enters. GPS belongs to the ride timeline and remains separate from route grouping.
