import re

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import User

USERNAME_CLEAN = re.compile(r"[^a-zA-Z0-9._-]+")


class UserSerializer(serializers.ModelSerializer):
    """Shape matches GET /api/me in Frontend/DASHBOARD-API.md."""

    name = serializers.SerializerMethodField()
    joined_at = serializers.DateTimeField(source="date_joined", read_only=True)
    avatar_url = serializers.SerializerMethodField()
    notifications = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "name",
            "email",
            "workspace",
            "role",
            "phone",
            "location",
            "joined_at",
            "avatar_url",
            "notifications",
        ]
        read_only_fields = ["id", "role", "joined_at"]

    def get_name(self, obj):
        return obj.display_name

    def get_avatar_url(self, obj):
        if not obj.avatar:
            return ""
        request = self.context.get("request")
        url = obj.avatar.url
        return request.build_absolute_uri(url) if request else url

    def get_notifications(self, obj):
        return {
            "verification": obj.notify_verification,
            "activity": obj.notify_activity,
            "product": obj.notify_product,
        }


class NotificationSettingsSerializer(serializers.Serializer):
    """The three switches on the profile page. Any subset may be sent."""

    verification = serializers.BooleanField(required=False)
    activity = serializers.BooleanField(required=False)
    product = serializers.BooleanField(required=False)


class ProfileUpdateSerializer(serializers.ModelSerializer):
    """PATCH /api/me.

    The frontend sends the whole profile form back, so unknown keys are
    ignored on purpose: a leftover field must never break a save.

    `role` is not in this serializer at all. That is deliberate: a payload
    that says {"role": "admin"} changes nothing, otherwise anyone could
    promote themselves by editing the request.
    """

    name = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(required=False, allow_blank=True)
    # allow_blank so an empty box becomes the default below, not a 400.
    workspace = serializers.CharField(max_length=120, required=False, allow_blank=True)
    notifications = NotificationSettingsSerializer(required=False)

    class Meta:
        model = User
        fields = ["name", "email", "workspace", "phone", "location", "notifications"]

    def validate_name(self, value):
        value = " ".join(value.split())
        if not value:
            raise serializers.ValidationError("Name cannot be empty.")
        return value

    def validate_email(self, value):
        value = value.strip()
        if not value:
            return ""
        clash = User.objects.filter(email__iexact=value).exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError(
                "That email is already used by another account."
            )
        return value

    def validate_workspace(self, value):
        # `workspace` is required in the API contract, so never store "".
        return value.strip() or "Personal workspace"

    def validate_phone(self, value):
        return value.strip()

    def validate_location(self, value):
        return value.strip()

    def update(self, instance, validated_data):
        notifications = validated_data.pop("notifications", None)
        name = validated_data.pop("name", None)

        if name is not None:
            # "Asha K" -> first_name="Asha", last_name="K". display_name puts
            # them back together with get_full_name().
            first, _, last = name.partition(" ")
            instance.first_name = first
            instance.last_name = last

        for field, value in validated_data.items():
            setattr(instance, field, value)

        if notifications:
            for key, value in notifications.items():
                setattr(instance, f"notify_{key}", value)

        instance.save()
        return instance


class RegisterSerializer(serializers.Serializer):
    """POST /api/auth/register.

    The sign-up form only asks for name, email and password, so the username
    is derived from the email address. Django still needs one; the frontend
    never sees it and signs in with the email.
    """

    name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(
        write_only=True, max_length=128, trim_whitespace=False
    )

    def validate_name(self, value):
        value = " ".join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError("Enter your full name.")
        return value

    def validate_email(self, value):
        value = value.strip()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(
                "An account with that email already exists."
            )
        return value

    def validate(self, attrs):
        # A temporary unsaved user lets Django's similarity validator compare
        # the password with the name and email.
        candidate = User(
            username=self._username_base(attrs["email"]), email=attrs["email"]
        )
        try:
            validate_password(attrs["password"], candidate)
        except DjangoValidationError as error:
            raise serializers.ValidationError({"password": list(error.messages)})
        return attrs

    def create(self, validated_data):
        first, _, last = validated_data["name"].partition(" ")
        user = User(
            username=self._unique_username(validated_data["email"]),
            email=validated_data["email"],
            first_name=first[:150],
            last_name=last[:150],
            role=User.Role.MEMBER,
        )
        user.set_password(validated_data["password"])
        user.save()
        return user

    @staticmethod
    def _username_base(email):
        local = email.split("@")[0]
        base = USERNAME_CLEAN.sub("", local).strip("._-").lower()
        return (base or "user")[:140]

    @classmethod
    def _unique_username(cls, email):
        base = cls._username_base(email)
        candidate = base
        suffix = 1
        while User.objects.filter(username__iexact=candidate).exists():
            suffix += 1
            candidate = f"{base}{suffix}"
        return candidate
