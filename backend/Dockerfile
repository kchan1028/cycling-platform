FROM python:3.11-slim

# Prevent Python from writing .pyc files and enable unbuffered logging
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Install dependencies
COPY requirements.txt /app/
RUN pip install --no-cache-dir -r requirements.txt

# Copy project files
COPY . /app/

# Expose Django port
EXPOSE 8000

# Run migrations, ensure the cache table (rate limits) and serve with gunicorn.
# docker-compose overrides this with runserver for local development.
CMD ["sh", "-c", "python manage.py migrate && python manage.py createcachetable && gunicorn core.wsgi --bind 0.0.0.0:8000 --workers 3 --access-logfile -"]
