"""PyMySQL is used instead of mysqlclient.

mysqlclient is a compiled driver; on some Windows machines Application
Control blocks its DLL. PyMySQL is pure Python, so it always loads.

pymysql.install_as_MySQLdb() lets Django's "django.db.backends.mysql"
engine use PyMySQL without any other change.
"""

import pymysql

pymysql.install_as_MySQLdb()
