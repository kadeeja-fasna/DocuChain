from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import User


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + (
        (
            "DocuChain",
            {"fields": ("role", "workspace", "phone", "location", "avatar")},
        ),
        (
            "Notifications",
            {"fields": ("notify_verification", "notify_activity", "notify_product")},
        ),
    )
    add_fieldsets = UserAdmin.add_fieldsets + (
        ("DocuChain", {"fields": ("role", "workspace")}),
    )
    list_display = ("username", "email", "role", "workspace", "is_staff")
    list_filter = UserAdmin.list_filter + ("role",)
    search_fields = ("username", "email", "first_name", "last_name", "workspace")
