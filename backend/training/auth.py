import json

from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .models import Athlete


def current_athlete(request):
    return Athlete.objects.get_or_create(
        user=request.user,
        defaults={'name': request.user.get_full_name() or request.user.username},
    )[0]


@require_http_methods(['GET', 'POST'])
@csrf_protect
def session(request):
    if request.method == 'POST':
        try:
            data = json.loads(request.body)
        except (ValueError, UnicodeDecodeError):
            return JsonResponse({'detail': 'Invalid request.'}, status=400)
        if not isinstance(data, dict):
            return JsonResponse({'detail': 'Invalid request.'}, status=400)
        action = data.get('action', 'login')
        if action == 'logout':
            logout(request)
        elif action in ('login', 'register'):
            username = data.get('username', '')
            password = data.get('password', '')
            if not isinstance(username, str) or not isinstance(password, str):
                return JsonResponse({'detail': 'Username and password are required.'}, status=400)
            username = username.strip()
            if action == 'register':
                role = data.get('role', 'athlete')
                if role not in ('athlete', 'coach'):
                    return JsonResponse({'detail': 'Invalid role.'}, status=400)
                user = get_user_model()(username=username)
                try:
                    user.full_clean(exclude=['password'])
                    validate_password(password, user=user)
                    with transaction.atomic():
                        user.set_password(password)
                        user.save()
                        Athlete.objects.create(user=user, name=username, role=role)
                except ValidationError as exc:
                    return JsonResponse({'detail': ' '.join(exc.messages)}, status=400)
                except IntegrityError:
                    return JsonResponse({'detail': 'Username is already taken.'}, status=400)
            else:
                user = authenticate(request, username=username, password=password)
                if user is None:
                    return JsonResponse({'detail': 'Incorrect username or password.'}, status=400)
            login(request, user)
            current_athlete(request)
        else:
            return JsonResponse({'detail': 'Unknown action.'}, status=400)
    return JsonResponse({
        'user': {'id': request.user.pk, 'username': request.user.username} if request.user.is_authenticated else None,
        'csrf_token': get_token(request),
    })
