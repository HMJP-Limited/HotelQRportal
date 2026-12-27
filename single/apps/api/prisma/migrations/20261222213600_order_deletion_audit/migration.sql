-- Only the permanent deletion records need lookup during new order placement.
CREATE INDEX audit_deleted_outlet_number ON audit_logs
  (("before"->>'outletId'), ("before"->>'number') text_pattern_ops)
  WHERE action = 'order.deleted';
CREATE INDEX audit_deleted_request ON audit_logs (("before"->>'keyHash'))
  WHERE action = 'order.deleted';
