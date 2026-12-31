ALTER TABLE staff_access_groups
 ADD COLUMN category text NOT NULL DEFAULT 'Others'
 CHECK (category IN ('Business Executives','Management Team','Supervising Staff','Finance Collection','Others')),
 ADD COLUMN primary_roles text[] NOT NULL DEFAULT '{}';
