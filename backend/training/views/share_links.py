"""Shared links: the rider makes, lists and revokes them; anyone with a link reads what it shares (no sign-in)."""
from datetime import date

from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Activity
from training.services import share_links


class ShareInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=['ride', 'recap'])
    activity_id = serializers.IntegerField(required=False)
    month = serializers.RegexField(r'\A\d{4}-(0[1-9]|1[0-2])\Z', required=False)   # YYYY-MM
    include_route = serializers.BooleanField(required=False, default=False)

    def validate(self, data):
        if data['kind'] == 'ride' and 'activity_id' not in data:
            raise serializers.ValidationError('Send activity_id for a shared ride.')
        if data['kind'] == 'recap' and 'month' not in data:
            raise serializers.ValidationError('Send month (YYYY-MM) for a shared recap.')
        if data.get('month') and int(data['month'][:4]) < 2000:
            raise serializers.ValidationError('Choose a month from 2000 on.')
        return data


@api_view(['GET', 'POST'])
def shares(request):
    """GET: the rider's shared links. POST {kind, activity_id | month, include_route}: a new link."""
    athlete = current_athlete(request)
    if request.method == 'POST':
        form = ShareInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        ride = get_object_or_404(Activity, pk=data['activity_id'], athlete=athlete) if data['kind'] == 'ride' else None
        month = None
        if data['kind'] == 'recap':
            year, number = map(int, data['month'].split('-'))
            month = date(year, number, 1)
        try:
            link = share_links.create(athlete, data['kind'], ride=ride, month=month, include_route=data['include_route'])
        except share_links.ShareError as exc:
            return Response({'detail': str(exc)}, status=400)
        return Response({'created': link.slug, 'links': share_links.listed(athlete)}, status=201)
    return Response({'links': share_links.listed(athlete)})


@api_view(['DELETE'])
def share_detail(request, link_id):
    """Revokes a link: its page is gone at once."""
    athlete = current_athlete(request)
    get_object_or_404(athlete.share_links, pk=link_id).delete()
    return Response({'links': share_links.listed(athlete)})


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def shared(request, slug):
    payload = share_links.public(slug) if len(slug) <= 32 else None
    if payload is None:
        return Response({'detail': 'This link was removed or never existed.'}, status=404)
    response = Response(payload)
    response['X-Robots-Tag'] = 'noindex'
    response['Cache-Control'] = 'no-store'   # a revoked link stops working at once, even for someone who opened it
    return response
