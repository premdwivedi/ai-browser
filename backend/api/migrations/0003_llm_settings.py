# Generated migration for LLM Settings feature
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0002_chat_history'),
    ]

    operations = [
        migrations.CreateModel(
            name='LLMSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('provider', models.CharField(choices=[('ChatOpenAI', 'OpenAI'), ('ChatGoogle', 'Google'), ('ChatAnthropic', 'Anthropic'), ('ChatBrowserUse', 'Browser Use')], default='ChatBrowserUse', help_text='LLM provider selection', max_length=50)),
                ('model_name', models.CharField(default='gpt-4o-mini', help_text='Model name for the selected provider', max_length=255)),
                ('api_key', models.CharField(blank=True, help_text='API key for the selected provider (encrypted)', max_length=1000)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'verbose_name': 'LLM Settings',
                'verbose_name_plural': 'LLM Settings',
            },
        ),
    ]
